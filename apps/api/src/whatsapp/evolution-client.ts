import { Inject, Injectable } from '@nestjs/common';
import type { WhatsappMessageStatus } from '@personallife/contracts';
import { z } from 'zod';
import { DomainError } from '../common/errors/domain-error';
import { APP_CONFIG } from '../config/app-config';
import type { AppConfig } from '../config/app-config';
import { getLogger } from '../telemetry/logger';
import type { ChannelInstance, SentMessage, WhatsappChannel } from './whatsapp-channel';

export const EVOLUTION_WEBHOOK_PATH = '/v1/webhooks/evolution';
export const EVOLUTION_WEBHOOK_SECRET_HEADER = 'X-Webhook-Secret';

/** `connect` waits 2 s in the server, and `sendText` waits for WhatsApp. */
const REQUEST_TIMEOUT_MS = 15_000;

/** The state in the memory of the server. `missing`: the server has no instance with this name. */
export type EvolutionState = 'open' | 'connecting' | 'close' | 'missing';

export interface PairingCodes {
  qrCode: string | null;
  pairingCode: string | null;
}

const StateResponse = z.object({ instance: z.object({ state: z.string() }) });
const ConnectResponse = z.object({
  code: z.string().nullish(),
  pairingCode: z.string().nullish(),
});
const InstancesResponse = z.array(z.object({ ownerJid: z.string().nullish() }));
const SendResponse = z.object({
  key: z.object({ id: z.string().min(1) }),
  status: z.string().nullish(),
});
const UnknownNumberResponse = z.object({
  response: z.object({ message: z.array(z.object({ exists: z.literal(false) })).min(1) }),
});

const MESSAGE_STATUS: Record<string, WhatsappMessageStatus> = {
  ERROR: 'failed',
  PENDING: 'queued',
  SERVER_ACK: 'sent',
  DELIVERY_ACK: 'delivered',
  READ: 'read',
  PLAYED: 'read',
};

interface EvolutionRequest {
  operation: string;
  method: 'GET' | 'POST' | 'DELETE';
  path: string;
  /** The token of the instance. Without it, the request uses the global key. */
  token?: string;
  body?: unknown;
}

interface EvolutionReply {
  status: number;
  ok: boolean;
  body: unknown;
}

function unavailable(detail: string): DomainError {
  return new DomainError('WHATSAPP_UNAVAILABLE', 503, detail);
}

/**
 * HTTP client of the Evolution API v2.3.7 (WhatsApp Web numbers of the tenants). The logs hold only the
 * operation and the HTTP status: the URL and the bodies can hold a phone, a token, or a message.
 */
@Injectable()
export class EvolutionClient implements WhatsappChannel {
  private readonly logger = getLogger('evolution-client');

  constructor(@Inject(APP_CONFIG) private readonly config: AppConfig) {}

  isConfigured(): boolean {
    return Boolean(this.config.EVOLUTION_API_URL);
  }

  /** Creates the instance with its own token and webhook. It does not start the pairing. */
  async createInstance({ instanceName, token }: ChannelInstance): Promise<void> {
    await this.expectOk({
      operation: 'createInstance',
      method: 'POST',
      path: '/instance/create',
      body: {
        instanceName,
        token,
        integration: 'WHATSAPP-BAILEYS',
        qrcode: false,
        // LGPD: no groups and no history of the phone of the trainer.
        groupsIgnore: true,
        syncFullHistory: false,
        rejectCall: false,
        alwaysOnline: false,
        readMessages: false,
        readStatus: false,
        webhook: {
          enabled: true,
          url:
            this.config.EVOLUTION_WEBHOOK_URL ?? this.config.publicApiUrl + EVOLUTION_WEBHOOK_PATH,
          headers: { [EVOLUTION_WEBHOOK_SECRET_HEADER]: this.config.EVOLUTION_WEBHOOK_SECRET },
          byEvents: false,
          base64: false,
          // No message event: the API stores no message yet, so it must not receive the content.
          events: ['CONNECTION_UPDATE'],
        },
      },
    });
  }

  /** Ends the session and deletes the instance with its data. A missing instance is a success. */
  async deleteInstance(instanceName: string): Promise<void> {
    const request: EvolutionRequest = {
      operation: 'deleteInstance',
      method: 'DELETE',
      path: `/instance/delete/${instanceName}`,
    };
    const reply = await this.request(request);
    if (!reply.ok && reply.status !== 404) throw this.failure(request, reply);
  }

  async getState({ instanceName, token }: ChannelInstance): Promise<EvolutionState> {
    const request: EvolutionRequest = {
      operation: 'getState',
      method: 'GET',
      path: `/instance/connectionState/${instanceName}`,
      token,
    };
    const reply = await this.request(request);
    if (reply.status === 404) return 'missing';
    if (!reply.ok) throw this.failure(request, reply);
    const { state } = this.parse(StateResponse, request, reply).instance;
    return state === 'open' || state === 'connecting' ? state : 'close';
  }

  /**
   * Starts the pairing of a closed instance, or reads the current codes of an instance in `connecting`.
   * The server uses `phone` (pairing code) only when it starts the pairing.
   */
  async connect({ instanceName, token }: ChannelInstance, phone?: string): Promise<PairingCodes> {
    const request: EvolutionRequest = {
      operation: 'connect',
      method: 'GET',
      path: `/instance/connect/${instanceName}${phone ? `?number=${phone}` : ''}`,
      token,
    };
    const body = this.parse(ConnectResponse, request, await this.expectOk(request));
    return { qrCode: body.code ?? null, pairingCode: body.pairingCode ?? null };
  }

  /** The number of a paired instance (digits only), or null. */
  async getOwnerPhone({ instanceName, token }: ChannelInstance): Promise<string | null> {
    const request: EvolutionRequest = {
      operation: 'getOwnerPhone',
      method: 'GET',
      path: `/instance/fetchInstances?instanceName=${instanceName}`,
      token,
    };
    const [instance] = this.parse(InstancesResponse, request, await this.expectOk(request));
    return phoneOfJid(instance?.ownerJid);
  }

  /** CAUTION: the server does not answer when the instance is not `open`. Read the state first. */
  async sendText(
    { instanceName, token }: ChannelInstance,
    to: string,
    text: string,
  ): Promise<SentMessage> {
    const request: EvolutionRequest = {
      operation: 'sendText',
      method: 'POST',
      path: `/message/sendText/${instanceName}`,
      token,
      // No preview: the server would open the URL of a magic link.
      body: { number: to, text, linkPreview: false },
    };
    const reply = await this.request(request);
    if (reply.status === 400 && UnknownNumberResponse.safeParse(reply.body).success) {
      throw new DomainError(
        'WHATSAPP_CLIENT_PHONE_INVALID',
        422,
        'The phone number does not have a WhatsApp account',
      );
    }
    if (!reply.ok) throw this.failure(request, reply);
    const sent = this.parse(SendResponse, request, reply);
    return { messageId: sent.key.id, status: MESSAGE_STATUS[sent.status ?? ''] ?? 'queued' };
  }

  private async expectOk(request: EvolutionRequest): Promise<EvolutionReply> {
    const reply = await this.request(request);
    if (!reply.ok) throw this.failure(request, reply);
    return reply;
  }

  private failure({ operation }: EvolutionRequest, { status }: EvolutionReply): DomainError {
    this.logger.warn({ operation, status }, 'evolution api returned an error status');
    return unavailable(`The WhatsApp server returned ${status} (${operation})`);
  }

  private parse<T>(
    schema: z.ZodType<T>,
    { operation }: EvolutionRequest,
    reply: EvolutionReply,
  ): T {
    const parsed = schema.safeParse(reply.body);
    if (parsed.success) return parsed.data;
    const issues = parsed.error.issues.map((issue) => issue.path.join('.'));
    this.logger.error({ operation, issues }, 'evolution api returned an unexpected body');
    throw unavailable(`The WhatsApp server returned an unexpected answer (${operation})`);
  }

  private async request({ operation, method, path, token, body }: EvolutionRequest) {
    const { EVOLUTION_API_URL: url, EVOLUTION_API_KEY: globalKey } = this.config;
    if (!url || !globalKey) {
      throw unavailable('The WhatsApp integration is not configured in this environment');
    }
    try {
      const response = await fetch(url.replace(/\/$/, '') + path, {
        method,
        headers: {
          apikey: token ?? globalKey,
          ...(body === undefined ? {} : { 'Content-Type': 'application/json' }),
        },
        body: body === undefined ? null : JSON.stringify(body),
        signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
      });
      const text = await response.text();
      return { status: response.status, ok: response.ok, body: parseJson(text) };
    } catch (error) {
      // The message of a fetch error holds no URL. The cause holds the host and the port only.
      this.logger.error({ err: error, operation }, 'evolution api request failed');
      throw unavailable(`The WhatsApp server did not answer (${operation})`);
    }
  }
}

function parseJson(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return undefined;
  }
}

/** `5511987654321:12@s.whatsapp.net` -> `5511987654321`. Null for an anonymous id (`@lid`). */
export function phoneOfJid(jid: string | null | undefined): string | null {
  return /^(\d{10,15})(?::\d+)?@s\.whatsapp\.net$/.exec(jid ?? '')?.[1] ?? null;
}
