/**
 * Server state and mutations for the paid BotCenter WhatsApp tenant integration:
 * - `GET /v1/whatsapp/status`
 * - `POST /v1/whatsapp/instance/connect`
 * - `POST /v1/whatsapp/bot/publish`
 * - `POST /v1/clients/:id/whatsapp/messages`
 */
import { useMutation, useQuery } from '@tanstack/react-query';
import {
  ConnectWhatsappInstanceResponse,
  PublishWhatsappBotResponse,
  SendClientWhatsappMessageResponse,
  TenantWhatsappStatus,
  type ConnectWhatsappInstanceRequest,
  type SendClientWhatsappMessageRequest,
} from '@personallife/contracts';
import { getContainer, type Container } from '../../services/container.ts';

export const WHATSAPP_STATUS_PATH = '/v1/whatsapp/status';
export const WHATSAPP_CONNECT_PATH = '/v1/whatsapp/instance/connect';
export const WHATSAPP_PUBLISH_BOT_PATH = '/v1/whatsapp/bot/publish';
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

export function usePublishWhatsappBot(container: Container = getContainer()) {
  return useMutation({
    mutationFn: () =>
      container.http.post(WHATSAPP_PUBLISH_BOT_PATH, undefined, {
        schema: PublishWhatsappBotResponse,
      }),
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
