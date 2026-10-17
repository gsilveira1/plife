/**
 * TanStack Query hooks of the clients slice. Keys start with `['clients', ...]`; every mutation invalidates
 * the list and refreshes the detail it changed.
 */
import {
  useInfiniteQuery,
  useMutation,
  useQuery,
  useQueryClient,
  type QueryClient,
} from '@tanstack/react-query';
import type {
  ChangeModalityRequest,
  Client,
  CreateClientRequest,
  SetPinRequest,
  UpdateClientRequest,
  UpdateEntitlementsRequest,
} from '@personallife/contracts';
import type { Container } from '../../services/container.ts';
import { clientsApi, type ClientListFilters } from './api.ts';

export const clientKeys = {
  all: ['clients'] as const,
  lists: () => ['clients', 'list'] as const,
  list: (filters: ClientListFilters) => ['clients', 'list', filters] as const,
  detail: (id: string) => ['clients', 'detail', id] as const,
  history: (id: string) => ['clients', 'history', id] as const,
};

function api(container: Container) {
  return clientsApi(container.http);
}

async function afterClientChange(queryClient: QueryClient, client: Client): Promise<void> {
  queryClient.setQueryData(clientKeys.detail(client.id), client);
  await queryClient.invalidateQueries({ queryKey: clientKeys.lists() });
}

export function useClientsInfinite(container: Container, filters: ClientListFilters) {
  return useInfiniteQuery({
    queryKey: clientKeys.list(filters),
    queryFn: ({ pageParam }) => api(container).list(filters, pageParam),
    initialPageParam: undefined as string | undefined,
    getNextPageParam: (last) => last.nextCursor ?? undefined,
  });
}

export function useClient(container: Container, id: string) {
  return useQuery({
    queryKey: clientKeys.detail(id),
    queryFn: () => api(container).get(id),
  });
}

export function useModalityHistory(container: Container, id: string) {
  return useQuery({
    queryKey: clientKeys.history(id),
    queryFn: () => api(container).modalityHistory(id),
  });
}

export function useCreateClient(container: Container) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (input: { body: CreateClientRequest; idempotencyKey: string }) =>
      api(container).create(input.body, input.idempotencyKey),
    onSuccess: (client) => afterClientChange(queryClient, client),
  });
}

export function useUpdateClient(container: Container, id: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (body: UpdateClientRequest) => api(container).update(id, body),
    onSuccess: (client) => afterClientChange(queryClient, client),
  });
}

export function useChangeModality(container: Container, id: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (body: ChangeModalityRequest) => api(container).changeModality(id, body),
    onSuccess: async (client) => {
      await afterClientChange(queryClient, client);
      await queryClient.invalidateQueries({ queryKey: clientKeys.history(id) });
    },
  });
}

export function useUpdateEntitlements(container: Container, id: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (body: UpdateEntitlementsRequest) => api(container).updateEntitlements(id, body),
    onSuccess: (client) => afterClientChange(queryClient, client),
  });
}

export function useSetPin(container: Container, id: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (body: SetPinRequest) => api(container).setPin(id, body),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: clientKeys.detail(id) });
      await queryClient.invalidateQueries({ queryKey: clientKeys.lists() });
    },
  });
}

export function useCreateLink(container: Container, id: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: () => api(container).createLink(id),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: clientKeys.detail(id) }),
  });
}

export function useExportClient(container: Container, id: string) {
  return useMutation({ mutationFn: () => api(container).exportData(id) });
}

export function useDeleteClient(container: Container, id: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: () => api(container).remove(id),
    onSuccess: async () => {
      queryClient.removeQueries({ queryKey: clientKeys.detail(id) });
      queryClient.removeQueries({ queryKey: clientKeys.history(id) });
      await queryClient.invalidateQueries({ queryKey: clientKeys.lists() });
    },
  });
}
