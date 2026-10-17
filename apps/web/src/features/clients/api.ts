/**
 * Typed calls of the clients slice over the http client of the container. The contracts validate every
 * response, so a drift between the API and the PWA fails loudly instead of rendering wrong data.
 */
import {
  Client,
  ClientExport,
  ClientPage,
  LinkCreated,
  ModalityChange,
  type ChangeModalityRequest,
  type ClientModality,
  type ClientStatus,
  type CreateClientRequest,
  type SetPinRequest,
  type UpdateClientRequest,
  type UpdateEntitlementsRequest,
} from '@personallife/contracts';
import { rereadById, type HttpClient } from '../../services/http.ts';

export interface ClientListFilters {
  q?: string | undefined;
  status?: ClientStatus | undefined;
  modality?: ClientModality | undefined;
  trainerId?: string | undefined;
}

export const PAGE_SIZE = 20;

function listPath(filters: ClientListFilters, cursor: string | undefined): string {
  const params = new URLSearchParams();
  params.set('limit', String(PAGE_SIZE));
  if (cursor) params.set('cursor', cursor);
  if (filters.q) params.set('q', filters.q);
  if (filters.status) params.set('status', filters.status);
  if (filters.modality) params.set('modality', filters.modality);
  if (filters.trainerId) params.set('trainerId', filters.trainerId);
  return `/v1/clients?${params.toString()}`;
}

export function clientsApi(http: HttpClient) {
  return {
    list: (filters: ClientListFilters, cursor?: string) =>
      http.get(listPath(filters, cursor), { schema: ClientPage }),
    get: (id: string) => http.get(`/v1/clients/${id}`, { schema: Client }),
    create: (body: CreateClientRequest, idempotencyKey: string) =>
      http.post('/v1/clients', body, {
        schema: Client,
        idempotencyKey,
        // A replay has only the id: read the client again.
        reread: rereadById((id) => http.get(`/v1/clients/${id}`, { schema: Client })),
      }),
    update: (id: string, body: UpdateClientRequest) =>
      http.put(`/v1/clients/${id}`, body, { schema: Client }),
    changeModality: (id: string, body: ChangeModalityRequest) =>
      http.put(`/v1/clients/${id}/modality`, body, { schema: Client }),
    modalityHistory: (id: string) =>
      http.get(`/v1/clients/${id}/modality-history`, { schema: ModalityChange.array() }),
    updateEntitlements: (id: string, body: UpdateEntitlementsRequest) =>
      http.put(`/v1/clients/${id}/entitlements`, body, { schema: Client }),
    setPin: (id: string, body: SetPinRequest) => http.put<void>(`/v1/clients/${id}/pin`, body),
    createLink: (id: string) =>
      http.post(`/v1/clients/${id}/link`, undefined, { schema: LinkCreated }),
    exportData: (id: string) => http.get(`/v1/clients/${id}/export`, { schema: ClientExport }),
    remove: (id: string) => http.delete<void>(`/v1/clients/${id}`),
  };
}

export type ClientsApi = ReturnType<typeof clientsApi>;
