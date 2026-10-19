import { Injectable } from '@nestjs/common';
import type { ServicePlanPeriod } from '@personallife/contracts';
import type { NameIdCursor } from '../common/pagination/keyset-cursor';
import type { Prisma, ServicePlan } from '../generated/prisma/client';
import type { TenantTx } from '../tenancy/prisma.service';
import { CLIENT_PLAN_INCLUDE } from './service-plans.mapper';
import type { ClientPlanRow } from './service-plans.mapper';

export interface ListServicePlansFilter {
  q?: string | undefined;
  includeInactive: boolean;
  /** The keyset of the list: `name, id` (the same shape as the cursor of the clients list). */
  after?: NameIdCursor | undefined;
  limit: number;
}

export interface ServicePlanChanges {
  name?: string | undefined;
  description?: string | null | undefined;
  priceCents?: number | undefined;
  period?: ServicePlanPeriod | undefined;
  active?: boolean | undefined;
}

export interface NewClientPlan {
  tenantId: string;
  clientId: string;
  planId: string;
  priceCents: number;
  period: ServicePlanPeriod;
  startsOn: Date;
  assignedById: string;
}

/**
 * Data access of the service plans module. Every method takes the tenant-scoped client (or transaction)
 * of the caller, so RLS and the tenant filter always apply.
 */
@Injectable()
export class ServicePlansRepository {
  /** Page ordered by `name, id`. Returns `limit + 1` rows so the caller knows whether a next page exists. */
  list(db: TenantTx, filter: ListServicePlansFilter): Promise<ServicePlan[]> {
    const where: Prisma.ServicePlanWhereInput = {};
    if (!filter.includeInactive) where.active = true;
    if (filter.q) where.name = { contains: filter.q, mode: 'insensitive' };
    if (filter.after) {
      where.OR = [
        { name: { gt: filter.after.name } },
        { name: filter.after.name, id: { gt: filter.after.id } },
      ];
    }
    return db.servicePlan.findMany({
      where,
      orderBy: [{ name: 'asc' }, { id: 'asc' }],
      take: filter.limit + 1,
    });
  }

  findById(db: TenantTx, id: string): Promise<ServicePlan | null> {
    return db.servicePlan.findUnique({ where: { id } });
  }

  /**
   * Reads the plan with a share lock until the end of the transaction (RN46, P2-A7). A parallel deactivation
   * waits for the commit of the caller, or the caller waits for it and then reads the new `active` value.
   */
  async findForShare(tx: TenantTx, id: string): Promise<ServicePlan | null> {
    const locked = await tx.$queryRaw<{ id: string }[]>`
      SELECT "id" FROM "service_plans" WHERE "id" = ${id}::uuid FOR SHARE`;
    if (locked.length === 0) return null;
    return tx.servicePlan.findUnique({ where: { id } });
  }

  /**
   * `activeClients` of each plan in ONE grouped query (no N+1): the current periods of clients that are
   * not soft deleted. A plan without a current period is not in the map.
   */
  async activeClientCounts(db: TenantTx, planIds: string[]): Promise<Map<string, number>> {
    if (planIds.length === 0) return new Map();
    const groups = await db.clientServicePlan.groupBy({
      by: ['planId'],
      where: { planId: { in: planIds }, endsOn: null, client: { deletedAt: null } },
      _count: { _all: true },
    });
    return new Map(groups.map((group) => [group.planId, group._count._all]));
  }

  /** RN46: true when a client plan (current or ended) uses the plan. */
  async isInUse(db: TenantTx, planId: string): Promise<boolean> {
    const row = await db.clientServicePlan.findFirst({ where: { planId }, select: { id: true } });
    return row !== null;
  }

  create(
    tx: TenantTx,
    data: {
      tenantId: string;
      name: string;
      description: string | null;
      priceCents: number;
      period: ServicePlanPeriod;
      createdById: string;
    },
  ): Promise<ServicePlan> {
    return tx.servicePlan.create({ data });
  }

  /** Optimistic update on `version`. False when the version is stale or the plan does not exist. */
  async updateVersioned(
    tx: TenantTx,
    id: string,
    version: number,
    changes: ServicePlanChanges,
  ): Promise<boolean> {
    const result = await tx.servicePlan.updateMany({
      where: { id, version },
      data: { ...changes, version: { increment: 1 } },
    });
    return result.count === 1;
  }

  async delete(tx: TenantTx, id: string): Promise<void> {
    await tx.servicePlan.delete({ where: { id } });
  }

  // ---------------------------------------------------------------------------
  // Client plans
  // ---------------------------------------------------------------------------

  findCurrent(db: TenantTx, clientId: string): Promise<ClientPlanRow | null> {
    return db.clientServicePlan.findFirst({
      where: { clientId, endsOn: null },
      include: CLIENT_PLAN_INCLUDE,
    });
  }

  /** Ends the current period. False when a parallel request ended it first. */
  async endPeriod(tx: TenantTx, id: string, endsOn: Date): Promise<boolean> {
    const result = await tx.clientServicePlan.updateMany({
      where: { id, endsOn: null },
      data: { endsOn },
    });
    return result.count === 1;
  }

  /** The partial unique index `client_service_plans_current_key` refuses a second current period. */
  insertPeriod(tx: TenantTx, data: NewClientPlan): Promise<ClientPlanRow> {
    return tx.clientServicePlan.create({ data, include: CLIENT_PLAN_INCLUDE });
  }

  /** All periods of the client: newest first for the trainer, oldest first for the LGPD export. */
  periodsOf(db: TenantTx, clientId: string, order: 'newest' | 'oldest'): Promise<ClientPlanRow[]> {
    const direction = order === 'newest' ? 'desc' : 'asc';
    return db.clientServicePlan.findMany({
      where: { clientId },
      include: CLIENT_PLAN_INCLUDE,
      orderBy: [{ startsOn: direction }, { createdAt: direction }, { id: direction }],
    });
  }
}
