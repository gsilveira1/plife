/**
 * Server state of the sheets (TanStack Query over `container.http`).
 * The client names come from `GET /v1/clients` (the `clients` slice), so the lists can group by client.
 */
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  ClientPage,
  Sheet,
  SheetPage,
  SheetWithExercises,
  type CreateSheetRequest,
  type SheetStatus,
  type UpdateSheetRequest,
} from '@personallife/contracts';
import { getContainer } from '../../services/container.ts';

export const sheetKeys = {
  all: ['sheets'] as const,
  list: (filter: { clientId?: string; status?: SheetStatus }) =>
    ['sheets', 'list', filter] as const,
  detail: (id: string) => ['sheets', 'detail', id] as const,
  full: (id: string) => ['sheets', 'full', id] as const,
  clients: ['sheets', 'clients'] as const,
};

function withQuery(path: string, params: Record<string, string | undefined>): string {
  const search = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) if (value) search.set(key, value);
  const text = search.toString();
  return text ? `${path}?${text}` : path;
}

/** Every sheet the trainer can read (`GET /v1/sheets`), one page of 100. */
export function useAllSheets(status?: SheetStatus) {
  return useQuery({
    queryKey: sheetKeys.list({ status }),
    queryFn: () =>
      getContainer().http.get(withQuery('/v1/sheets', { status, limit: '100' }), {
        schema: SheetPage,
      }),
  });
}

export function useClientSheets(clientId: string) {
  return useQuery({
    queryKey: sheetKeys.list({ clientId }),
    queryFn: () =>
      getContainer().http.get(withQuery(`/v1/clients/${clientId}/sheets`, { limit: '100' }), {
        schema: SheetPage,
      }),
  });
}

/** Active clients of the trainer, for the names and the client choosers. */
export function useClients() {
  return useQuery({
    queryKey: sheetKeys.clients,
    queryFn: () =>
      getContainer().http.get('/v1/clients?limit=100&status=ACTIVE', { schema: ClientPage }),
  });
}

export function useSheet(id: string) {
  return useQuery({
    queryKey: sheetKeys.detail(id),
    queryFn: () => getContainer().http.get(`/v1/sheets/${id}`, { schema: Sheet }),
  });
}

export function useSheetFull(id: string) {
  return useQuery({
    queryKey: sheetKeys.full(id),
    queryFn: () => getContainer().http.get(`/v1/sheets/${id}/full`, { schema: SheetWithExercises }),
  });
}

function useInvalidateSheets() {
  const queryClient = useQueryClient();
  return (sheet?: Sheet) => {
    if (sheet) queryClient.setQueryData(sheetKeys.detail(sheet.id), sheet);
    void queryClient.invalidateQueries({ queryKey: sheetKeys.all });
  };
}

export function useCreateSheet() {
  const done = useInvalidateSheets();
  return useMutation({
    mutationFn: ({ clientId, body }: { clientId: string; body: CreateSheetRequest }) =>
      getContainer().http.post(`/v1/clients/${clientId}/sheets`, body, { schema: Sheet }),
    onSuccess: done,
  });
}

export function useUpdateSheet() {
  const done = useInvalidateSheets();
  return useMutation({
    mutationFn: ({ id, body }: { id: string; body: UpdateSheetRequest }) =>
      getContainer().http.put(`/v1/sheets/${id}`, body, { schema: Sheet }),
    onSuccess: done,
  });
}

export function useActivateSheet() {
  const done = useInvalidateSheets();
  return useMutation({
    mutationFn: (id: string) =>
      getContainer().http.post(`/v1/sheets/${id}/activate`, undefined, { schema: Sheet }),
    onSuccess: done,
  });
}

export function useArchiveSheet() {
  const done = useInvalidateSheets();
  return useMutation({
    mutationFn: (id: string) =>
      getContainer().http.post(`/v1/sheets/${id}/archive`, undefined, { schema: Sheet }),
    onSuccess: done,
  });
}

export function useDuplicateSheet() {
  const done = useInvalidateSheets();
  return useMutation({
    mutationFn: ({ id, clientId }: { id: string; clientId?: string }) =>
      getContainer().http.post(withQuery(`/v1/sheets/${id}/duplicate`, { clientId }), undefined, {
        schema: Sheet,
      }),
    onSuccess: done,
  });
}

export function useDeleteSheet() {
  const done = useInvalidateSheets();
  return useMutation({
    mutationFn: (id: string) => getContainer().http.delete<void>(`/v1/sheets/${id}`),
    onSuccess: () => done(),
  });
}
