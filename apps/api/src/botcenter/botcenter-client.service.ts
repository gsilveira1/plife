import { randomUUID } from 'node:crypto';
import { Inject, Injectable } from '@nestjs/common';
import { BOTCENTER_INSTANCE_STATUSES, BOTCENTER_MESSAGE_STATUSES } from '@personallife/contracts';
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

export interface PersonalLifeBotPayload {
  id?: string;
  name: string;
  instance_ids: string[];
  definition: {
    initial_state: string;
    variables: Record<string, string | number | boolean>;
    states: Record<string, unknown>;
  };
}

export function buildPersonalLifeBotDefinition(
  publicApiUrl: string,
  instanceId: string,
  botId: string = PERSONAL_LIFE_BOT_ID,
  enabled: boolean = true,
): PersonalLifeBotPayload {
  const base = publicApiUrl.replace(/\/$/, '');
  return {
    id: botId,
    name: 'Assistente PersonalLife',
    instance_ids: enabled ? [instanceId] : [],
    definition: {
      initial_state: 'verificar_carteira',
      variables: {
        intencao: '',
      },
      states: {
        verificar_carteira: {
          transitions: [
            {
              condition: {
                type: 'external',
                url: `${base}/v1/webhooks/botcenter/eligibility`,
                timeout_ms: 2000,
                expect: { path: '/eligible', equals: true },
              },
              target: 'boas_vindas',
            },
            {
              condition: { type: 'any' },
              target: 'bloqueado',
            },
          ],
        },
        bloqueado: {
          final: true,
          transitions: [],
        },
        boas_vindas: {
          on_enter: [
            {
              type: 'send_message',
              message: {
                type: 'buttons',
                text: 'Olá! Bem-vindo ao PersonalLife 💪\nComo posso ajudar hoje?',
                buttons: [
                  { id: 'ver_treino', title: 'Ver meu treino' },
                  { id: 'agendar_aula', title: 'Agendar avaliação' },
                  { id: 'falar_personal', title: 'Falar com o personal' },
                ],
                footer: 'Escolha uma opção',
              },
            },
          ],
          transitions: [
            {
              condition: { type: 'button', id: 'ver_treino' },
              target: 'consultar_treino',
              actions: [{ type: 'set_variable', name: 'intencao', value: 'ver_treino' }],
            },
            {
              condition: { type: 'button', id: 'agendar_aula' },
              target: 'agendar_avaliacao',
              actions: [{ type: 'set_variable', name: 'intencao', value: 'agendar_aula' }],
            },
            {
              condition: { type: 'button', id: 'falar_personal' },
              target: 'atendimento_humano',
              actions: [{ type: 'set_variable', name: 'intencao', value: 'falar_personal' }],
            },
            {
              condition: { type: 'any' },
              target: 'boas_vindas',
            },
          ],
          timeout: {
            after_seconds: 3600,
            target: 'sem_resposta',
          },
        },
        consultar_treino: {
          final: true,
          on_enter: [
            {
              type: 'call_webhook',
              url: `${base}/v1/webhooks/botcenter/workout-request`,
            },
            {
              type: 'send_message',
              message: {
                type: 'text',
                text: 'Estou buscando seu treino atualizado no PersonalLife, só um instante!',
              },
            },
          ],
          transitions: [],
        },
        agendar_avaliacao: {
          final: true,
          on_enter: [
            {
              type: 'call_webhook',
              url: `${base}/v1/webhooks/botcenter/schedule-evaluation`,
            },
            {
              type: 'send_message',
              message: {
                type: 'text',
                text: 'Recebemos seu pedido de avaliação! Seu personal enviará os horários disponíveis em instantes.',
              },
            },
          ],
          transitions: [],
        },
        atendimento_humano: {
          on_enter: [
            {
              type: 'send_message',
              message: {
                type: 'text',
                text: 'Transferindo para o seu Personal Trainer. Aguarde um instante!',
              },
            },
            {
              type: 'handoff',
            },
          ],
          transitions: [],
        },
        sem_resposta: {
          final: true,
          on_enter: [
            {
              type: 'send_message',
              message: {
                type: 'text',
                text: 'Vou encerrar o atendimento por inatividade. Quando precisar, é só mandar uma mensagem!',
              },
            },
          ],
          transitions: [],
        },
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

    // 1. Check if an active instance already exists in BotCenter (e.g. configured via BotCenter dashboard or previous call)
    try {
      const listData = await this.requestJson(
        `${baseUrl}/v1/instances?external_ref=${encodeURIComponent(externalRef)}`,
        {
          method: 'GET',
          headers: {
            Authorization: `Bearer ${apiKey}`,
          },
        },
        'listInstances',
      );
      const items = Array.isArray(listData['data']) ? listData['data'] : [];
      const matched = items.find(
        (item) =>
          typeof item === 'object' &&
          item !== null &&
          item['external_ref'] === externalRef &&
          item['status'] !== 'logged_out',
      ) as Record<string, unknown> | undefined;

      if (matched) {
        const instanceId =
          (typeof matched['id'] === 'string' ? matched['id'] : undefined) ??
          (typeof matched['instance_id'] === 'string' ? matched['instance_id'] : undefined) ??
          (typeof matched['instanceId'] === 'string' ? matched['instanceId'] : undefined);

        if (instanceId) {
          return {
            instanceId,
            status: parseInstanceStatus(matched['status'], 'created'),
            phoneMasked:
              typeof matched['phone_masked'] === 'string'
                ? matched['phone_masked']
                : typeof matched['phoneMasked'] === 'string'
                  ? matched['phoneMasked']
                  : null,
          };
        }
      }
    } catch (listErr) {
      this.logger.warn(
        { err: listErr, externalRef },
        'could not query existing instances before create',
      );
    }

    // 2. Create the instance. Do NOT send a static Idempotency-Key with a dynamic consent_at timestamp,
    // which causes 409 IDEMPOTENCY_KEY_REUSED if retried.
    let data: Record<string, unknown>;
    try {
      data = await this.requestJson(
        `${baseUrl}/v1/instances`,
        {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${apiKey}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({
            external_ref: externalRef,
            consent_at: new Date().toISOString(),
          }),
        },
        'createInstance',
      );
    } catch (createErr) {
      // If a 409 conflict occurred (e.g. stale idempotency key from previous run or race condition),
      // attempt recovery by querying the instance again
      try {
        const fallbackList = await this.requestJson(
          `${baseUrl}/v1/instances?external_ref=${encodeURIComponent(externalRef)}`,
          {
            method: 'GET',
            headers: {
              Authorization: `Bearer ${apiKey}`,
            },
          },
          'listInstancesFallback',
        );
        const fallbackItems = Array.isArray(fallbackList['data']) ? fallbackList['data'] : [];
        const fallbackMatched = fallbackItems.find(
          (item) =>
            typeof item === 'object' && item !== null && item['external_ref'] === externalRef,
        ) as Record<string, unknown> | undefined;
        if (fallbackMatched && typeof fallbackMatched['id'] === 'string') {
          return {
            instanceId: fallbackMatched['id'],
            status: parseInstanceStatus(fallbackMatched['status'], 'created'),
            phoneMasked:
              typeof fallbackMatched['phone_masked'] === 'string'
                ? fallbackMatched['phone_masked']
                : null,
          };
        }
      } catch {
        // Fall through to re-throw original error
      }
      throw createErr;
    }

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

  async publishPersonalLifeBot(
    instanceId: string,
    options?: { botId?: string; enabled?: boolean },
  ): Promise<{
    botId: string;
    signingSecret: string | null;
  }> {
    const { baseUrl, apiKey } = this.requireCredentials();
    const botId = options?.botId ?? PERSONAL_LIFE_BOT_ID;
    const enabled = options?.enabled ?? true;
    const definition = buildPersonalLifeBotDefinition(
      this.config.publicApiUrl,
      instanceId,
      botId,
      enabled,
    );

    const data = await this.requestJson(
      `${baseUrl}/v1/bots/${botId}`,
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
      botId,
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
      let errorDetail = '';
      try {
        const text = await response.text();
        if (text) {
          detail = `${detail}: ${text.slice(0, 500)}`;
          try {
            const parsed = JSON.parse(text) as { detail?: string; message?: string };
            errorDetail = parsed.detail ?? parsed.message ?? '';
          } catch {
            errorDetail = text.slice(0, 100);
          }
        }
      } catch {
        // Ignore body parse errors on error response
      }
      this.logger.warn(
        { url, operation, status: response.status, detail },
        'botcenter upstream returned non-2xx status',
      );
      const msg = errorDetail
        ? `BotCenter upstream returned ${response.status} during ${operation}: ${errorDetail}`
        : `BotCenter upstream returned ${response.status} during ${operation}`;
      throw new DomainError('WHATSAPP_UNAVAILABLE', 503, msg);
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
