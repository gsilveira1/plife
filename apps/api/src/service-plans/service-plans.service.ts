import { Injectable } from '@nestjs/common';
import type {
  CreateServicePlanRequest,
  ListServicePlansQuery,
  ServicePlan as ServicePlanDto,
  ServicePlanPage,
  UpdateServicePlanRequest,
} from '@personallife/contracts';
import { AuditService } from '../audit/audit.service';
import type { UserPrincipal } from '../authz/principal';
import { encodeClientCursor } from '../clients/cursor';
import { ConflictError, NotFoundError } from '../common/errors/domain-error';
import type { ServicePlan } from '../generated/prisma/client';
import { PrismaService } from '../tenancy/prisma.service';
import type { TenantTx } from '../tenancy/prisma.service';
import { getLogger } from '../telemetry/logger';
import { toServicePlanDto } from './service-plans.mapper';
import { ServicePlansRepository } from './service-plans.repository';
import type { ServicePlanChanges } from './service-plans.repository';
import {
  countDbConflict,
  decodePlanCursor,
  isForeignKeyViolation,
  isUniqueViolation,
  tenantOf,
} from './support';

const NAME_TAKEN = 'A service plan with this name exists in the tenant';
const IN_USE = 'A client plan uses this service plan. Deactivate the plan instead.';

/**
 * The service plans of the tenant (section 16.1, RN44 and RN46). The plans belong to the tenant: every user
 * with `service-plan:read` or `service-plan:write` reaches every plan of the active tenant.
 */
@Injectable()
export class ServicePlansService {
  private readonly logger = getLogger('service-plans');

  constructor(
    private readonly prisma: PrismaService,
    private readonly repository: ServicePlansRepository,
    private readonly audit: AuditService,
  ) {}

  /** Ordered by `name, id` with a keyset cursor. `activeClients` comes from one grouped query. */
  async list(user: UserPrincipal, query: ListServicePlansQuery): Promise<ServicePlanPage> {
    const db = this.prisma.forTenant(tenantOf(user));
    const after = query.cursor ? decodePlanCursor(query.cursor) : undefined;
    const { rows, counts } = await db.$transaction(async (tx) => {
      const found = await this.repository.list(tx, {
        q: query.q,
        includeInactive: query.includeInactive,
        after,
        limit: query.limit,
      });
      const ids = found.slice(0, query.limit).map((row) => row.id);
      return { rows: found, counts: await this.repository.activeClientCounts(tx, ids) };
    });
    const page = rows.slice(0, query.limit);
    const last = page[page.length - 1];
    return {
      items: page.map((row) => toServicePlanDto(row, counts.get(row.id) ?? 0)),
      nextCursor:
        rows.length > query.limit && last
          ? encodeClientCursor({ name: last.name, id: last.id })
          : null,
    };
  }

  async get(user: UserPrincipal, id: string): Promise<ServicePlanDto> {
    const db = this.prisma.forTenant(tenantOf(user));
    return db.$transaction(async (tx) => this.withCount(tx, await this.requirePlan(tx, id)));
  }

  /** RN44: the name is unique in the tenant (409 `CONFLICT`). */
  async create(user: UserPrincipal, input: CreateServicePlanRequest): Promise<ServicePlanDto> {
    const tenantId = tenantOf(user);
    const db = this.prisma.forTenant(tenantId);
    try {
      const row = await db.$transaction(async (tx) => {
        const created = await this.repository.create(tx, {
          tenantId,
          name: input.name,
          description: input.description ?? null,
          priceCents: input.priceCents,
          period: input.period,
          createdById: user.userId,
        });
        await this.recordAudit(tx, user, tenantId, 'service-plan.create', created.id, null);
        return created;
      });
      this.logger.info({ tenantId, planId: row.id }, 'service plan created');
      return toServicePlanDto(row, 0);
    } catch (error) {
      throw this.nameConflictOr(error, tenantId);
    }
  }

  /**
   * Optimistic `version` (409 `VERSION_CONFLICT`). A new price or period does not change the client plans:
   * each period keeps the copies of the day it started (RN45).
   */
  async update(
    user: UserPrincipal,
    id: string,
    input: UpdateServicePlanRequest,
  ): Promise<ServicePlanDto> {
    const tenantId = tenantOf(user);
    const db = this.prisma.forTenant(tenantId);
    const existing = await this.requirePlan(db, id);
    const { version, ...changes } = input;
    try {
      const row = await db.$transaction(async (tx) => {
        const updated = await this.repository.updateVersioned(tx, id, version, changes);
        if (!updated) {
          throw new ConflictError(
            'The service plan was changed by another request. Reload and try again.',
            'VERSION_CONFLICT',
          );
        }
        const reason = activeChangeReason(existing, changes);
        await this.recordAudit(tx, user, tenantId, 'service-plan.update', id, reason);
        return this.requirePlan(tx, id);
      });
      return this.withCount(db, row);
    } catch (error) {
      throw this.nameConflictOr(error, tenantId);
    }
  }

  /**
   * RN46: a plan that a client uses or used cannot be deleted (409 `SERVICE_PLAN_IN_USE`). The FK of
   * `client_service_plans.planId` is RESTRICT, so a client plan that a parallel request inserts after the
   * check also gives 409, not 500.
   */
  async remove(user: UserPrincipal, id: string): Promise<void> {
    const tenantId = tenantOf(user);
    const db = this.prisma.forTenant(tenantId);
    try {
      await db.$transaction(async (tx) => {
        await this.requirePlan(tx, id);
        if (await this.repository.isInUse(tx, id))
          throw new ConflictError(IN_USE, 'SERVICE_PLAN_IN_USE');
        await this.repository.delete(tx, id);
        await this.recordAudit(tx, user, tenantId, 'service-plan.delete', id, null);
      });
    } catch (error) {
      if (!isForeignKeyViolation(error)) throw error;
      countDbConflict('in-use-race');
      this.logger.warn(
        { tenantId, planId: id, err: error },
        'service plan delete refused by the foreign key of a client plan',
      );
      throw new ConflictError(IN_USE, 'SERVICE_PLAN_IN_USE');
    }
  }

  private async requirePlan(db: TenantTx, id: string): Promise<ServicePlan> {
    const row = await this.repository.findById(db, id);
    if (!row) throw new NotFoundError('Service plan not found');
    return row;
  }

  private async withCount(db: TenantTx, row: ServicePlan): Promise<ServicePlanDto> {
    const counts = await this.repository.activeClientCounts(db, [row.id]);
    return toServicePlanDto(row, counts.get(row.id) ?? 0);
  }

  /** Maps the unique violation of `(tenantId, name)` to 409 `CONFLICT`. Other errors pass unchanged. */
  private nameConflictOr(error: unknown, tenantId: string): unknown {
    if (!isUniqueViolation(error)) return error;
    countDbConflict('name-taken');
    this.logger.warn({ tenantId, err: error }, 'service plan name refused by the unique index');
    return new ConflictError(NAME_TAKEN, 'CONFLICT');
  }

  private async recordAudit(
    tx: TenantTx,
    user: UserPrincipal,
    tenantId: string,
    action: string,
    planId: string,
    reason: string | null,
  ): Promise<void> {
    await this.audit.record(
      { tenantId, actorType: 'USER', actorId: user.userId, action, targetId: planId, reason },
      tx,
    );
  }
}

/** The audit reason of a PATCH that changes the active state: `active:false` or `active:true`. */
function activeChangeReason(existing: ServicePlan, changes: ServicePlanChanges): string | null {
  if (changes.active === undefined || changes.active === existing.active) return null;
  return `active:${String(changes.active)}`;
}
