/**
 * Server state and mutations for the paid WhatsApp tenant integration:
 * - `GET /v1/whatsapp/status`
 * - `POST /v1/whatsapp/instance/connect`
 * - `GET /v1/whatsapp/instance/connection` (polled while the number connects)
 * - `POST /v1/clients/:id/whatsapp/messages`
 */
import { useMutation, useQuery } from '@tanstack/react-query';
import {
  SendClientWhatsappMessageResponse,
  TenantWhatsappStatus,
  WhatsappConnectionDto,
  type ConnectWhatsappInstanceRequest,
  type SendClientWhatsappMessageRequest,
} from '@personallife/contracts';
import { getContainer, type Container } from '../../services/container.ts';

export const WHATSAPP_STATUS_PATH = '/v1/whatsapp/status';
export const WHATSAPP_CONNECT_PATH = '/v1/whatsapp/instance/connect';
export const WHATSAPP_CONNECTION_PATH = '/v1/whatsapp/instance/connection';
export const clientWhatsappMessagesPath = (clientId: string) =>
  `/v1/clients/${clientId}/whatsapp/messages`;

export const whatsappKeys = {
  status: ['whatsapp', 'status'] as const,
  connection: ['whatsapp', 'connection'] as const,
};

export function useWhatsappStatus(container: Container = getContainer()) {
  return useQuery({
    queryKey: whatsappKeys.status,
    queryFn: () => container.http.get(WHATSAPP_STATUS_PATH, { schema: TenantWhatsappStatus }),
  });
}

export function useConnectWhatsappInstance(container: Container = getContainer()) {
  return useMutation({
    mutationFn: (body: ConnectWhatsappInstanceRequest) =>
      container.http.post(WHATSAPP_CONNECT_PATH, body, {
        schema: WhatsappConnectionDto,
      }),
    onSuccess: async (connection) => {
      // An earlier poll must not replace the new QR code with the old one.
      await container.queryClient.cancelQueries({ queryKey: whatsappKeys.connection });
      container.queryClient.setQueryData(whatsappKeys.connection, connection);
      void container.queryClient.invalidateQueries({ queryKey: whatsappKeys.status });
    },
  });
}

/** Time between two reads of the connection: WhatsApp changes the QR code every few seconds. */
export const WHATSAPP_CONNECTION_INTERVAL_MS = 3_000;

/**
 * Live connection of the number while the trainer connects it. It polls only in the statuses `created` and
 * `connecting`, and stops on a final status or on an error. The data starts with the response of the connect
 * request. `gcTime: 0`, because the QR code and the pairing code give access to the number.
 */
export function useWhatsappConnection(container: Container, enabled: boolean) {
  return useQuery({
    queryKey: whatsappKeys.connection,
    queryFn: () => container.http.get(WHATSAPP_CONNECTION_PATH, { schema: WhatsappConnectionDto }),
    enabled,
    staleTime: WHATSAPP_CONNECTION_INTERVAL_MS,
    gcTime: 0,
    refetchInterval: ({ state }) =>
      state.status === 'success' &&
      (state.data?.status === 'created' || state.data?.status === 'connecting')
        ? WHATSAPP_CONNECTION_INTERVAL_MS
        : false,
  });
}

export function useSendClientWhatsappMessage(container: Container, clientId: string) {
  return useMutation({
    mutationFn: (body: SendClientWhatsappMessageRequest) =>
      container.http.post(clientWhatsappMessagesPath(clientId), body, {
        schema: SendClientWhatsappMessageResponse,
      }),
  });
}
