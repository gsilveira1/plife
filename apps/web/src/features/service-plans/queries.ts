/**
 * TanStack Query hooks of the service plans slice. Keys start with `['service-plans', ...]`. A change of a
 * client plan changes `activeClients`, so it also invalidates the plan lists and details.
 */
import {
  useInfiniteQuery,
  useMutation,
  useQuery,
  useQueryClient,
  type QueryClient,
} from '@tanstack/react-query';
import type {
  AssignClientServicePlanRequest,
  ClientServicePlanHistory,
  CreateServicePlanRequest,
  ServicePlan,
  UpdateServicePlanRequest,
} from '@personallife/contracts';
import type { Container } from '../../services/container.ts';
import { SELECT_PAGE_SIZE, servicePlansApi, type ServicePlanListFilters } from './api.ts';

export const servicePlanKeys = {
  all: ['service-plans'] as const,
  lists: () => ['service-plans', 'list'] as const,
  list: (filters: ServicePlanListFilters) => ['service-plans', 'list', filters] as const,
  active: () => ['service-plans', 'list', 'active-select'] as const,
  detail: (id: string) => ['service-plans', 'detail', id] as const,
  details: () => ['service-plans', 'detail'] as const,
  ofClient: (clientId: string) => ['service-plans', 'client', clientId] as const,
};

function api(container: Container) {
  return servicePlansApi(container.http);
}

async function afterPlanChange(queryClient: QueryClient, plan: ServicePlan): Promise<void> {
  queryClient.setQueryData(servicePlanKeys.detail(plan.id), plan);
  await queryClient.invalidateQueries({ queryKey: servicePlanKeys.lists() });
}

async function afterClientPlanChange(
  queryClient: QueryClient,
  clientId: string,
  history: ClientServicePlanHistory,
): Promise<void> {
  queryClient.setQueryData(servicePlanKeys.ofClient(clientId), history);
  await queryClient.invalidateQueries({ queryKey: servicePlanKeys.lists() });
  await queryClient.invalidateQueries({ queryKey: servicePlanKeys.details() });
}

export function useServicePlansInfinite(container: Container, filters: ServicePlanListFilters) {
  return useInfiniteQuery({
    queryKey: servicePlanKeys.list(filters),
    queryFn: ({ pageParam }) => api(container).list(filters, pageParam),
    initialPageParam: undefined as string | undefined,
    getNextPageParam: (last) => last.nextCursor ?? undefined,
  });
}

/** The active plans for the plan select of the client page (one page of 100 plans). */
export function useActiveServicePlans(container: Container, enabled = true) {
  return useQuery({
    queryKey: servicePlanKeys.active(),
    queryFn: () => api(container).list({}, undefined, SELECT_PAGE_SIZE),
    select: (page) => page.items,
    enabled,
  });
}

export function useServicePlan(container: Container, id: string) {
  return useQuery({
    queryKey: servicePlanKeys.detail(id),
    queryFn: () => api(container).get(id),
  });
}

export function useCreateServicePlan(container: Container) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (input: { body: CreateServicePlanRequest; idempotencyKey: string }) =>
      api(container).create(input.body, input.idempotencyKey),
    onSuccess: (plan) => afterPlanChange(queryClient, plan),
  });
}

export function useUpdateServicePlan(container: Container, id: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (body: UpdateServicePlanRequest) => api(container).update(id, body),
    onSuccess: (plan) => afterPlanChange(queryClient, plan),
  });
}

export function useDeleteServicePlan(container: Container, id: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: () => api(container).remove(id),
    onSuccess: async () => {
      queryClient.removeQueries({ queryKey: servicePlanKeys.detail(id) });
      await queryClient.invalidateQueries({ queryKey: servicePlanKeys.lists() });
    },
  });
}

export function useClientServicePlan(container: Container, clientId: string) {
  return useQuery({
    queryKey: servicePlanKeys.ofClient(clientId),
    queryFn: () => api(container).ofClient(clientId),
  });
}

export function useAssignClientServicePlan(container: Container, clientId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (body: AssignClientServicePlanRequest) => api(container).assign(clientId, body),
    onSuccess: (history) => afterClientPlanChange(queryClient, clientId, history),
  });
}

export function useEndClientServicePlan(container: Container, clientId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: () => api(container).end(clientId),
    onSuccess: (history) => afterClientPlanChange(queryClient, clientId, history),
  });
}
