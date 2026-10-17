import { Injectable } from '@nestjs/common';
import type {
  AdminTenant,
  AdminTenantDetail,
  ListTenantsQuery,
  PlatformStats,
  TenantAccessResponse,
  TenantPage,
  UpdateTenantPlanRequest,
} from '@personallife/contracts';
import { AuditService } from '../audit/audit.service';
import { TokenService } from '../auth/token.service';
import type { UserPrincipal } from '../authz/principal';
import { Clock } from '../common/clock';
import { NotFoundError } from '../common/errors/domain-error';
import type { Prisma } from '../generated/prisma/client';
import { getLogger } from '../telemetry/logger';
import { decodeCursor, toPage } from './cursor';
import { IMPERSONATION_TTL_SECONDS, buildImpersonationClaims } from './impersonation';
import { toTenantMember } from './mappers';
import { PlatformPrisma } from './platform-prisma';

const ACTIVE_CLIENTS: Prisma.ClientWhereInput = { status: 'ACTIVE', deletedAt: null };

const TENANT_COUNTS = {
  _count: { select: { memberships: true, clients: { where: ACTIVE_CLIENTS } } },
} as const;

type TenantRow = Prisma.TenantGetPayload<{ include: typeof TENANT_COUNTS }>;

function toAdminTenant(row: TenantRow): AdminTenant {
  return {
    id: row.id,
    name: row.name,
    plan: row.plan,
    activeClients: row._count.clients,
    memberCount: row._count.memberships,
    createdAt: row.createdAt.toISOString(),
  };
}

/** Tenants of the platform (section 7.4, console admin). Every method runs on the BYPASSRLS connection. */
@Injectable()
export class TenantsService {
  private readonly logger = getLogger('admin');

  constructor(
    private readonly platform: PlatformPrisma,
    private readonly audit: AuditService,
    private readonly tokens: TokenService,
    private readonly clock: Clock,
  ) {}

  /** One query with the counts of members and active clients (no N+1). */
  async list(query: ListTenantsQuery): Promise<TenantPage> {
    const cursorId = decodeCursor(query.cursor);
    const rows = await this.platform.db.tenant.findMany({
      where: {
        ...(query.q ? { name: { contains: query.q, mode: 'insensitive' } } : {}),
        ...(query.plan ? { plan: query.plan } : {}),
      },
      include: TENANT_COUNTS,
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      take: query.limit + 1,
      ...(cursorId ? { cursor: { id: cursorId }, skip: 1 } : {}),
    });
    const page = toPage(rows, query.limit);
    return { items: page.items.map(toAdminTenant), nextCursor: page.nextCursor };
  }

  async detail(tenantId: string): Promise<AdminTenantDetail> {
    const row = await this.platform.db.tenant.findUnique({
      where: { id: tenantId },
      include: {
        ...TENANT_COUNTS,
        memberships: {
          include: { role: { select: { key: true, scope: true } }, user: true },
          orderBy: { createdAt: 'asc' },
        },
      },
    });
    if (!row) throw new NotFoundError('Tenant not found');
    type MembershipRow = (typeof row.memberships)[number];
    const byUser = new Map<string, { user: MembershipRow['user']; memberships: MembershipRow[] }>();
    for (const membership of row.memberships) {
      const entry = byUser.get(membership.userId) ?? { user: membership.user, memberships: [] };
      entry.memberships.push(membership);
      byUser.set(membership.userId, entry);
    }
    return {
      ...toAdminTenant(row),
      updatedAt: row.updatedAt.toISOString(),
      members: [...byUser.values()].map((entry) => toTenantMember(entry.user, entry.memberships)),
    };
  }

  /** RN37: the plan changes by hand in the MVP. The audit row with the reason is in the same transaction. */
  async updatePlan(
    admin: UserPrincipal,
    tenantId: string,
    input: UpdateTenantPlanRequest,
  ): Promise<AdminTenantDetail> {
    await this.platform.db.$transaction(async (tx) => {
      const current = await tx.tenant.findUnique({
        where: { id: tenantId },
        select: { plan: true },
      });
      if (!current) throw new NotFoundError('Tenant not found');
      await tx.tenant.update({ where: { id: tenantId }, data: { plan: input.plan } });
      await this.audit.record(
        {
          tenantId,
          actorType: 'USER',
          actorId: admin.userId,
          action: 'admin.tenant.plan',
          targetId: tenantId,
          reason: `${current.plan}->${input.plan}: ${input.reason}`,
        },
        tx,
      );
    });
    this.logger.info({ tenantId, plan: input.plan }, 'tenant plan changed');
    return this.detail(tenantId);
  }

  /**
   * RN05: access with reason. The audit row is written first; its id travels in the token so that the
   * authenticator refuses a token without a record. The token carries the TENANT_OWNER role of the tenant.
   */
  async access(
    admin: UserPrincipal,
    tenantId: string,
    reason: string,
  ): Promise<TenantAccessResponse> {
    const tenant = await this.platform.db.tenant.findUnique({
      where: { id: tenantId },
      select: { id: true, name: true },
    });
    if (!tenant) throw new NotFoundError('Tenant not found');
    const ownerRole = await this.platform.db.role.findFirst({
      where: { tenantId: null, key: 'TENANT_OWNER', system: true },
      select: { id: true },
    });
    if (!ownerRole) throw new Error('System role TENANT_OWNER is missing: run the platform seed');
    const now = this.clock.now();
    const audit = await this.audit.record({
      tenantId,
      actorType: 'USER',
      actorId: admin.userId,
      action: 'admin.tenant.access',
      targetId: tenantId,
      reason,
    });
    const claims = buildImpersonationClaims({
      adminUserId: admin.userId,
      tenantId,
      tenantOwnerRoleId: ownerRole.id,
      auditId: audit.id,
      reason,
      now,
    });
    const { expiresAt, ...input } = claims;
    const signed = await this.tokens.signAccessToken(input, now, IMPERSONATION_TTL_SECONDS);
    this.logger.info({ tenantId, auditId: audit.id }, 'tenant access with reason issued');
    return {
      accessToken: signed.token,
      expiresIn: signed.expiresIn,
      auditId: audit.id,
      tenantId: tenant.id,
      tenantName: tenant.name,
      expiresAt: expiresAt.toISOString(),
    };
  }

  /** Cheap counters for the operations page: one query each. */
  async stats(): Promise<PlatformStats> {
    const db = this.platform.db;
    const since = new Date(this.clock.now().getTime() - 24 * 60 * 60 * 1000);
    const [byPlan, users, activeClients, sessionsLast24h] = await Promise.all([
      db.tenant.groupBy({ by: ['plan'], _count: { _all: true } }),
      db.user.count(),
      db.client.count({ where: ACTIVE_CLIENTS }),
      db.trainingSession.count({ where: { startedAt: { gte: since } } }),
    ]);
    const tenantsByPlan = { FREE: 0, START: 0, PRO: 0, STUDIO: 0 };
    for (const group of byPlan) tenantsByPlan[group.plan] = group._count._all;
    return { tenantsByPlan, users, activeClients, sessionsLast24h };
  }
}
