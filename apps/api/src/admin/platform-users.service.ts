import { Injectable } from '@nestjs/common';
import type {
  AdminUserDetail,
  AdminUserPage,
  CreatePlatformUserRequest,
  ListUsersQuery,
} from '@personallife/contracts';
import { AuditService } from '../audit/audit.service';
import { RefreshTokenService } from '../auth/refresh-token.service';
import type { UserPrincipal } from '../authz/principal';
import { ConflictError, NotFoundError } from '../common/errors/domain-error';
import { PasswordService } from '../crypto/password.service';
import type { Prisma } from '../generated/prisma/client';
import { getLogger } from '../telemetry/logger';
import { decodeCursor, toPage } from './cursor';
import { toAdminUser } from './mappers';
import { PlatformPrisma } from './platform-prisma';

const WITH_ROLES = {
  memberships: { include: { role: { select: { key: true, scope: true } } } },
} as const;

/** Pure rule: the platform keeps at least one PLATFORM_ADMIN membership. */
export function canRemovePlatformMembership(input: {
  roleKey: string;
  platformAdminCount: number;
}): boolean {
  if (input.roleKey !== 'PLATFORM_ADMIN') return true;
  return input.platformAdminCount > 1;
}

/** Platform users and their PLATFORM memberships (RN02). */
@Injectable()
export class PlatformUsersService {
  private readonly logger = getLogger('admin');

  constructor(
    private readonly platform: PlatformPrisma,
    private readonly audit: AuditService,
    private readonly passwords: PasswordService,
    private readonly refreshTokens: RefreshTokenService,
  ) {}

  async list(query: ListUsersQuery): Promise<AdminUserPage> {
    const cursorId = decodeCursor(query.cursor);
    const where: Prisma.UserWhereInput = {
      ...(query.q
        ? {
            OR: [
              { email: { contains: query.q, mode: 'insensitive' } },
              { name: { contains: query.q, mode: 'insensitive' } },
            ],
          }
        : {}),
      ...(query.tenantId ? { memberships: { some: { tenantId: query.tenantId } } } : {}),
    };
    const rows = await this.platform.db.user.findMany({
      where,
      include: WITH_ROLES,
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      take: query.limit + 1,
      ...(cursorId ? { cursor: { id: cursorId }, skip: 1 } : {}),
    });
    const page = toPage(rows, query.limit);
    return { items: page.items.map(toAdminUser), nextCursor: page.nextCursor };
  }

  /** Creates the account with one PLATFORM membership. MFA is enforced at the first login (RN05). */
  async create(admin: UserPrincipal, input: CreatePlatformUserRequest): Promise<AdminUserDetail> {
    const existing = await this.platform.db.user.findUnique({
      where: { email: input.email },
      select: { id: true },
    });
    if (existing) throw new ConflictError('E-mail already registered');
    const role = await this.platform.db.role.findFirst({
      where: { tenantId: null, key: input.roleKey, system: true },
      select: { id: true },
    });
    if (!role) throw new Error(`System role ${input.roleKey} is missing: run the platform seed`);
    const passwordHash = await this.passwords.hash(input.password);
    const userId = await this.platform.db.$transaction(async (tx) => {
      const user = await tx.user.create({
        data: { email: input.email, name: input.name, passwordHash },
        select: { id: true },
      });
      await tx.membership.create({ data: { userId: user.id, tenantId: null, roleId: role.id } });
      await this.audit.record(
        {
          tenantId: null,
          actorType: 'USER',
          actorId: admin.userId,
          action: 'admin.user.create',
          targetId: user.id,
          reason: input.roleKey,
        },
        tx,
      );
      return user.id;
    });
    this.logger.info({ userId, roleKey: input.roleKey }, 'platform user created');
    return this.detail(userId);
  }

  async detail(userId: string): Promise<AdminUserDetail> {
    const row = await this.platform.db.user.findUnique({
      where: { id: userId },
      include: WITH_ROLES,
    });
    if (!row) throw new NotFoundError('User not found');
    return toAdminUser(row);
  }

  /**
   * Removes one PLATFORM membership. The last PLATFORM_ADMIN cannot be removed (409).
   * A PLATFORM membership has no tenant, so it has no notices. A removal of a tenant membership must call
   * `NoticeRetentionService.deleteForMember` in the same transaction (notices plan, step 3).
   */
  async removeMembership(
    admin: UserPrincipal,
    userId: string,
    membershipId: string,
  ): Promise<void> {
    await this.platform.db.$transaction(async (tx) => {
      const membership = await tx.membership.findFirst({
        where: { id: membershipId, userId, tenantId: null },
        include: { role: { select: { id: true, key: true } } },
      });
      if (!membership) throw new NotFoundError('Platform membership not found');
      const platformAdminCount = await tx.membership.count({
        where: { tenantId: null, role: { key: 'PLATFORM_ADMIN', tenantId: null } },
      });
      if (!canRemovePlatformMembership({ roleKey: membership.role.key, platformAdminCount })) {
        throw new ConflictError('The last PLATFORM_ADMIN cannot be removed');
      }
      await tx.membership.delete({ where: { id: membershipId } });
      await this.audit.record(
        {
          tenantId: null,
          actorType: 'USER',
          actorId: admin.userId,
          action: 'admin.user.membership.remove',
          targetId: userId,
          reason: membership.role.key,
        },
        tx,
      );
    });
    // The open sessions of the user lose the role on the next refresh.
    await this.refreshTokens.revokeAllForUser(userId);
    this.logger.info({ userId }, 'platform membership removed');
  }
}
