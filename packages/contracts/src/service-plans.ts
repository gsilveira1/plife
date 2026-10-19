import { z } from 'zod';
import { CursorQuery, isoDate, isoDateTime, page, uuid, Versioned } from './common.js';
import { ServicePlanPeriod } from './enums.js';
import { PriceCents } from './admin.js';

/**
 * Patch 2 (architecture v1.4, section 16.1): the service plans of the trainer, for example
 * "Consultoria mensal" for R$ 300,00. A plan belongs to the tenant. A client has zero or one current plan,
 * and the API keeps the history. A plan that a client uses (now or in the history) cannot be deleted;
 * the trainer deactivates it. There are no payments and no charges in `v0.3.0`, and the client page does
 * not show the plan.
 */

export const ServicePlanName = z.string().trim().min(2).max(80);

export const ServicePlan = z.object({
  id: uuid,
  tenantId: uuid,
  name: z.string(),
  description: z.string().nullable(),
  priceCents: PriceCents,
  period: ServicePlanPeriod,
  /** An inactive plan stays in the history, but the trainer cannot give it to a client. */
  active: z.boolean(),
  /** The clients whose current plan is this plan. */
  activeClients: z.number().int().min(0),
  version: z.number().int(),
  createdAt: isoDateTime,
  updatedAt: isoDateTime,
});
export type ServicePlan = z.infer<typeof ServicePlan>;

/** `POST /v1/service-plans` (`service-plan:write`). The name is unique in the tenant (409 `CONFLICT`). */
export const CreateServicePlanRequest = z.object({
  name: ServicePlanName,
  description: z.string().trim().max(500).nullable().optional(),
  priceCents: PriceCents,
  period: ServicePlanPeriod,
});
export type CreateServicePlanRequest = z.infer<typeof CreateServicePlanRequest>;

/**
 * `PATCH /v1/service-plans/:id` (`service-plan:write`). A new price does not change the price of the
 * current client plans: each client plan keeps the price of the day it started.
 */
export const UpdateServicePlanRequest = z
  .object({
    name: ServicePlanName.optional(),
    description: z.string().trim().max(500).nullable().optional(),
    priceCents: PriceCents.optional(),
    period: ServicePlanPeriod.optional(),
    active: z.boolean().optional(),
  })
  .extend(Versioned.shape);
export type UpdateServicePlanRequest = z.infer<typeof UpdateServicePlanRequest>;

/** `GET /v1/service-plans` (`service-plan:read`): ordered by name. */
export const ListServicePlansQuery = CursorQuery.extend({
  q: z.string().trim().max(80).optional(),
  includeInactive: z.stringbool().default(false),
});
export type ListServicePlansQuery = z.infer<typeof ListServicePlansQuery>;

export const ServicePlanPage = page(ServicePlan);
export type ServicePlanPage = z.infer<typeof ServicePlanPage>;

/** One period of a plan of a client. `priceCents` and `period` are copies of the plan on `startsOn`. */
export const ClientServicePlan = z.object({
  id: uuid,
  clientId: uuid,
  planId: uuid,
  planName: z.string(),
  priceCents: PriceCents,
  period: ServicePlanPeriod,
  startsOn: isoDate,
  /** Null for the current plan. */
  endsOn: isoDate.nullable(),
  assignedById: uuid.nullable(),
  createdAt: isoDateTime,
});
export type ClientServicePlan = z.infer<typeof ClientServicePlan>;

/** `GET /v1/clients/:id/service-plan` (`service-plan:read` and the client policy): newest first. */
export const ClientServicePlanHistory = z.object({
  current: ClientServicePlan.nullable(),
  history: z.array(ClientServicePlan),
});
export type ClientServicePlanHistory = z.infer<typeof ClientServicePlanHistory>;

/**
 * `PUT /v1/clients/:id/service-plan` (`service-plan:write` and the client policy). The current plan, if
 * one exists, ends on `startsOn`. `startsOn` defaults to today (America/Sao_Paulo). It must be today or a
 * past date, and it cannot be before the start of the current plan (400 `VALIDATION_FAILED`). The same plan
 * with the same price and period is no change when `startsOn` is absent or equal to the current start;
 * another `startsOn` gives 400 `VALIDATION_FAILED`. An inactive plan gives 409 `SERVICE_PLAN_INACTIVE`.
 */
export const AssignClientServicePlanRequest = z.object({
  planId: uuid,
  startsOn: isoDate.optional(),
});
export type AssignClientServicePlanRequest = z.infer<typeof AssignClientServicePlanRequest>;

/**
 * The time zone of "today" for `startsOn` and `endsOn`. `DELETE /v1/clients/:id/service-plan` ends the
 * current plan today; 404 when the client has no current plan.
 */
export const CLIENT_SERVICE_PLAN_TIME_ZONE = 'America/Sao_Paulo';
