/**
 * Server state and mutations for the paid BotCenter WhatsApp tenant integration:
 * - `GET /v1/whatsapp/status`
 * - `POST /v1/whatsapp/instance/connect`
 * - `PUT /v1/whatsapp/bot` (activate / deactivate the bot; `POST /v1/whatsapp/bot/publish` is a legacy alias)
 * - `POST /v1/clients/:id/whatsapp/messages`
 */
import { useMutation, useQuery } from '@tanstack/react-query';
import {
  ConnectWhatsappInstanceResponse,
  SetWhatsappBotResponse,
  SendClientWhatsappMessageResponse,
  TenantWhatsappStatus,
  type ConnectWhatsappInstanceRequest,
  type SendClientWhatsappMessageRequest,
  type SetWhatsappBotRequest,
} from '@personallife/contracts';
import { getContainer, type Container } from '../../services/container.ts';

export const WHATSAPP_STATUS_PATH = '/v1/whatsapp/status';
export const WHATSAPP_CONNECT_PATH = '/v1/whatsapp/instance/connect';
export const WHATSAPP_BOT_PATH = '/v1/whatsapp/bot';
export const clientWhatsappMessagesPath = (clientId: string) =>
  `/v1/clients/${clientId}/whatsapp/messages`;

export const whatsappKeys = {
  status: ['whatsapp', 'status'] as const,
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
        schema: ConnectWhatsappInstanceResponse,
      }),
    onSuccess: () => {
      void container.queryClient.invalidateQueries({ queryKey: whatsappKeys.status });
    },
  });
}

/** Activates (`enabled: true`) or deactivates the tenant bot. Refreshes the status (`botPublished`). */
export function useSetWhatsappBot(container: Container = getContainer()) {
  return useMutation({
    mutationFn: (body: SetWhatsappBotRequest) =>
      container.http.put(WHATSAPP_BOT_PATH, body, { schema: SetWhatsappBotResponse }),
    onSuccess: () => {
      void container.queryClient.invalidateQueries({ queryKey: whatsappKeys.status });
    },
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
