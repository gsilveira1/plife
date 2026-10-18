import type {
  ClientServicePlan,
  ClientServicePlanHistory,
  ServicePlan as ServicePlanDto,
} from '@personallife/contracts';
import { toIsoDate } from '../clients/clients.mapper';
import type { Prisma, ServicePlan } from '../generated/prisma/client';

/** The plan name of a client plan comes from the plan (the name is not a copy, the price is). */
export const CLIENT_PLAN_INCLUDE = {
  plan: { select: { name: true } },
} satisfies Prisma.ClientServicePlanInclude;

export type ClientPlanRow = Prisma.ClientServicePlanGetPayload<{
  include: typeof CLIENT_PLAN_INCLUDE;
}>;

export function toServicePlanDto(row: ServicePlan, activeClients: number): ServicePlanDto {
  return {
    id: row.id,
    tenantId: row.tenantId,
    name: row.name,
    description: row.description,
    priceCents: row.priceCents,
    period: row.period,
    active: row.active,
    activeClients,
    version: row.version,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

/** `@db.Date` columns come back as a UTC midnight `Date`. */
function isoDateOf(value: Date): string {
  const iso = toIsoDate(value);
  if (!iso) throw new Error('A required date column is null');
  return iso;
}

export function toClientServicePlanDto(row: ClientPlanRow): ClientServicePlan {
  return {
    id: row.id,
    clientId: row.clientId,
    planId: row.planId,
    planName: row.plan.name,
    priceCents: row.priceCents,
    period: row.period,
    startsOn: isoDateOf(row.startsOn),
    endsOn: toIsoDate(row.endsOn),
    assignedById: row.assignedById,
    createdAt: row.createdAt.toISOString(),
  };
}

/**
 * `GET /v1/clients/:id/service-plan`: `current` is the period without `endsOn`; `history` holds the ended
 * periods. `rows` must be newest first, and the order stays.
 */
export function toClientServicePlanHistory(rows: ClientPlanRow[]): ClientServicePlanHistory {
  const current = rows.find((row) => row.endsOn === null);
  return {
    current: current ? toClientServicePlanDto(current) : null,
    history: rows.filter((row) => row.endsOn !== null).map(toClientServicePlanDto),
  };
}
