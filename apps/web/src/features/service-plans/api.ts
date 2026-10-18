/**
 * Typed calls of the service plans slice over the http client of the container. The contracts validate
 * every response (the routes of `packages/api-client` `api.servicePlans`).
 */
import {
  ClientServicePlanHistory,
  ServicePlan,
  ServicePlanPage,
  type AssignClientServicePlanRequest,
  type CreateServicePlanRequest,
  type UpdateServicePlanRequest,
} from '@personallife/contracts';
import { rereadById, type HttpClient } from '../../services/http.ts';

export interface ServicePlanListFilters {
  q?: string | undefined;
  includeInactive?: boolean | undefined;
}

export const PAGE_SIZE = 20;
/** The plan select of the client page loads the active plans in one page. */
export const SELECT_PAGE_SIZE = 100;

function listPath(filters: ServicePlanListFilters, cursor: string | undefined, limit: number) {
  const params = new URLSearchParams();
  params.set('limit', String(limit));
  if (cursor) params.set('cursor', cursor);
  if (filters.q) params.set('q', filters.q);
  if (filters.includeInactive) params.set('includeInactive', 'true');
  return `/v1/service-plans?${params.toString()}`;
}

export function servicePlansApi(http: HttpClient) {
  const get = (id: string) => http.get(`/v1/service-plans/${id}`, { schema: ServicePlan });
  return {
    list: (filters: ServicePlanListFilters, cursor?: string, limit = PAGE_SIZE) =>
      http.get(listPath(filters, cursor, limit), { schema: ServicePlanPage }),
    get,
    create: (body: CreateServicePlanRequest, idempotencyKey: string) =>
      http.post('/v1/service-plans', body, {
        schema: ServicePlan,
        idempotencyKey,
        // A replay has only the id: read the plan again.
        reread: rereadById(get),
      }),
    update: (id: string, body: UpdateServicePlanRequest) =>
      http.patch(`/v1/service-plans/${id}`, body, { schema: ServicePlan }),
    remove: (id: string) => http.delete<void>(`/v1/service-plans/${id}`),
    ofClient: (clientId: string) =>
      http.get(`/v1/clients/${clientId}/service-plan`, { schema: ClientServicePlanHistory }),
    assign: (clientId: string, body: AssignClientServicePlanRequest) =>
      http.put(`/v1/clients/${clientId}/service-plan`, body, { schema: ClientServicePlanHistory }),
    end: (clientId: string) =>
      http.delete(`/v1/clients/${clientId}/service-plan`, { schema: ClientServicePlanHistory }),
  };
}

export type ServicePlansApi = ReturnType<typeof servicePlansApi>;
