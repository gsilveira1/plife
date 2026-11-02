import { randomUUID } from 'node:crypto';
import { Inject, Injectable } from '@nestjs/common';
import {
  BOTCENTER_INSTANCE_STATUSES,
  BOTCENTER_MESSAGE_STATUSES,
} from '@personallife/contracts';
import type {
  BotCenterInstanceStatus,
  BotCenterMessageStatus,
  WhatsappConnectMethod,
} from '@personallife/contracts';
import { DomainError } from '../common/errors/domain-error';
import { APP_CONFIG } from '../config/app-config';
import type { AppConfig } from '../config/app-config';
import { getLogger } from '../telemetry/logger';

export const PERSONAL_LIFE_BOT_ID = 'personallife-assistant';
export const DEFAULT_BOTCENTER_RATE_LIMIT_PER_MINUTE = 20;

export interface PersonalLifeBotDefinition {
  id: string;
  name: string;
  instance_ids: string[];
  initial_state: string;
  states: Record<string, Record<string, unknown>>;
}

export function buildPersonalLifeBotDefinition(
  publicApiUrl: string,
  instanceId: string,
): PersonalLifeBotDefinition {
  const base = publicApiUrl.replace(/\/$/, '');
  return {
    id: PERSONAL_LIFE_BOT_ID,
    name: 'PersonalLife Assistant',
    instance_ids: [instanceId],
    initial_state: 'boas_vindas',
    states: {
      boas_vindas: {
        message:
          'Olá! Bem-vindo(a) ao atendimento automático do seu Personal Trainer pelo PersonalLife 💪\nComo posso ajudar hoje?',
        options: [
          { id: 'ver_treino', title: 'Ver meu treino', next_state: 'consultar_treino' },
          {
            id: 'agendar_avaliacao',
            title: 'Agendar avaliação',
            next_state: 'agendar_avaliacao',
          },
          {
            id: 'falar_personal',
            title: 'Falar com o personal',
            next_state: 'atendimento_humano',
          },
        ],
      },
      consultar_treino: {
        action: {
          type: 'call_webhook',
          url: `${base}/v1/webhooks/botcenter/workout-request`,
        },
        message: 'Recebemos seu pedido! Seu personal enviará o link atualizado do seu treino.',
        next_state: 'boas_vindas',
      },
      agendar_avaliacao: {
        action: {
          type: 'call_webhook',
          url: `${base}/v1/webhooks/botcenter/schedule-evaluation`,
        },
        message: 'Solicitação registrada! Seu personal entrará em contato para confirmar o horário.',
        next_state: 'boas_vindas',
      },
      atendimento_humano: {
        handoff: true,
        message: 'Transferindo sua conversa para o seu Personal Trainer. Aguarde um instante!',
      },
    },
  };
}

function parseInstanceStatus(
  value: unknown,
  fallback: BotCenterInstanceStatus,
): BotCenterInstanceStatus {
  if (
    typeof value === 'string' &&
    (BOTCENTER_INSTANCE_STATUSES as readonly string[]).includes(value)
  ) {
    return value as BotCenterInstanceStatus;
  }
  return fallback;
}

function parseMessageStatus(
  value: unknown,
  fallback: BotCenterMessageStatus,
): BotCenterMessageStatus {
  if (
    typeof value === 'string' &&
    (BOTCENTER_MESSAGE_STATUSES as readonly string[]).includes(value)
  ) {
    return value as BotCenterMessageStatus;
  }
  return fallback;
}

@Injectable()
export class BotCenterClientService {
  private readonly logger = getLogger('botcenter-client');

  constructor(@Inject(APP_CONFIG) private readonly config: AppConfig) {}

  isConfigured(): boolean {
    return Boolean(this.config.BOTCENTER_BASE_URL && this.config.BOTCENTER_API_KEY);
  }

  private requireCredentials(): { baseUrl: string; apiKey: string } {
    const baseUrl = this.config.BOTCENTER_BASE_URL?.replace(/\/$/, '');
    const apiKey = this.config.BOTCENTER_API_KEY;
    if (!baseUrl || !apiKey) {
      throw new DomainError(
        'WHATSAPP_UNAVAILABLE',
        503,
        'BotCenter WhatsApp integration is not configured in this environment',
      );
    }
    return { baseUrl, apiKey };
  }

  async ensureInstance(externalRef: string): Promise<{
    instanceId: string;
    status: BotCenterInstanceStatus;
    phoneMasked: string | null;
  }> {
    const { baseUrl, apiKey } = this.requireCredentials();
    const data = await this.requestJson(
      `${baseUrl}/v1/instances`,
      {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${apiKey}`,
          'Content-Type': 'application/json',
          'Idempotency-Key': `instance:${externalRef}`,
        },
        body: JSON.stringify({ external_ref: externalRef }),
      },
      'ensureInstance',
    );

    const instanceId =
      (typeof data['id'] === 'string' ? data['id'] : undefined) ??
      (typeof data['instance_id'] === 'string' ? data['instance_id'] : undefined) ??
      (typeof data['instanceId'] === 'string' ? data['instanceId'] : undefined);

    if (!instanceId) {
      throw new DomainError(
        'WHATSAPP_UNAVAILABLE',
        503,
        'BotCenter did not return a valid instance identifier',
      );
    }

    const status = parseInstanceStatus(data['status'], 'created');
    const phoneMasked =
      typeof data['phone_masked'] === 'string'
        ? data['phone_masked']
        : typeof data['phoneMasked'] === 'string'
          ? data['phoneMasked']
          : null;

    return { instanceId, status, phoneMasked };
  }

  async connectInstance(
    instanceId: string,
    input: { method: WhatsappConnectMethod; phone?: string },
  ): Promise<{
    status: BotCenterInstanceStatus;
    eventsUrl: string | null;
    pairingCode: string | null;
  }> {
    const { baseUrl, apiKey } = this.requireCredentials();
    const payload: Record<string, unknown> = { method: input.method };
    if (input.phone) {
      payload['phone'] = input.phone;
    }

    const data = await this.requestJson(
      `${baseUrl}/v1/instances/${instanceId}/connect`,
      {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${apiKey}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify(payload),
      },
      'connectInstance',
    );

    const status = parseInstanceStatus(data['status'], 'connecting');
    const eventsUrl =
      typeof data['events_url'] === 'string'
        ? data['events_url']
        : typeof data['eventsUrl'] === 'string'
          ? data['eventsUrl']
          : `${baseUrl}/v1/instances/${instanceId}/events`;
    const pairingCode =
      typeof data['pairing_code'] === 'string'
        ? data['pairing_code']
        : typeof data['pairingCode'] === 'string'
          ? data['pairingCode']
          : null;

    return { status, eventsUrl, pairingCode };
  }

  async publishPersonalLifeBot(instanceId: string): Promise<{
    botId: string;
    signingSecret: string | null;
  }> {
    const { baseUrl, apiKey } = this.requireCredentials();
    const definition = buildPersonalLifeBotDefinition(this.config.publicApiUrl, instanceId);

    const data = await this.requestJson(
      `${baseUrl}/v1/bots/${PERSONAL_LIFE_BOT_ID}`,
      {
        method: 'PUT',
        headers: {
          Authorization: `Bearer ${apiKey}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify(definition),
      },
      'publishPersonalLifeBot',
    );

    const signingSecret =
      typeof data['signing_secret'] === 'string'
        ? data['signing_secret']
        : typeof data['signingSecret'] === 'string'
          ? data['signingSecret']
          : null;

    return {
      botId: PERSONAL_LIFE_BOT_ID,
      signingSecret,
    };
  }

  async sendTextMessage(input: {
    instanceId: string;
    to: string;
    text: string;
    idempotencyKey?: string;
  }): Promise<{
    messageId: string;
    status: BotCenterMessageStatus;
  }> {
    const { baseUrl, apiKey } = this.requireCredentials();
    const idempotencyKey = input.idempotencyKey ?? randomUUID();

    const data = await this.requestJson(
      `${baseUrl}/v1/messages`,
      {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${apiKey}`,
          'Content-Type': 'application/json',
          'Idempotency-Key': idempotencyKey,
        },
        body: JSON.stringify({
          instance_id: input.instanceId,
          to: input.to,
          type: 'text',
          text: input.text,
        }),
      },
      'sendTextMessage',
    );

    const messageId =
      (typeof data['message_id'] === 'string' ? data['message_id'] : undefined) ??
      (typeof data['id'] === 'string' ? data['id'] : undefined) ??
      (typeof data['messageId'] === 'string' ? data['messageId'] : undefined) ??
      randomUUID();
    const status = parseMessageStatus(data['status'], 'queued');

    return { messageId, status };
  }

  private async requestJson(
    url: string,
    init: RequestInit,
    operation: string,
  ): Promise<Record<string, unknown>> {
    let response: Response;
    try {
      response = await fetch(url, init);
    } catch (error) {
      this.logger.error({ err: error, url, operation }, 'botcenter upstream request failed');
      throw new DomainError(
        'WHATSAPP_UNAVAILABLE',
        503,
        `BotCenter upstream request failed (${operation})`,
      );
    }

    if (!response.ok) {
      let detail = `HTTP ${response.status}`;
      try {
        const text = await response.text();
        if (text) detail = `${detail}: ${text.slice(0, 200)}`;
      } catch {
        // Ignore body parse errors on error response
      }
      this.logger.warn(
        { url, operation, status: response.status, detail },
        'botcenter upstream returned non-2xx status',
      );
      throw new DomainError(
        'WHATSAPP_UNAVAILABLE',
        503,
        `BotCenter upstream returned ${response.status} during ${operation}`,
      );
    }

    try {
      const parsed = (await response.json()) as unknown;
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
        return parsed as Record<string, unknown>;
      }
      return {};
    } catch {
      return {};
    }
  }
}
