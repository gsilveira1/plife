import { Inject, Injectable, Optional } from '@nestjs/common';
import type {
  BotCenterBotAction,
  BotCenterBotCallbackAckResponse,
  BotCenterBotCallbackRequest,
  BotCenterEligibilityRequest,
  BotCenterEligibilityResponse,
  BotCenterIgnoredReason,
  BotCenterWebhookAckResponse,
  BotCenterWebhookEvent,
} from '@personallife/contracts';
import { UnauthenticatedError } from '../common/errors/domain-error';
import { APP_CONFIG } from '../config/app-config';
import type { AppConfig } from '../config/app-config';
import { getLogger } from '../telemetry/logger';
import { maskPhone } from './botcenter-phone';
import { verifyBotCenterWebhookDetailed } from './botcenter-signature';
import { BotCenterWhatsappService } from './botcenter-whatsapp.service';

/** 24 hours: matches BotCenter's maximum retry schedule horizon. */
export const DEDUPE_TTL_MS = 24 * 60 * 60 * 1000;
/** Bounded memory cap for the in-memory idempotency cache and audit ring buffer. */
export const MAX_DEDUPE_ENTRIES = 10_000;
export const MAX_RECENT_RECORDS = 500;

export interface SignatureHeaders {
  webhookId: string | undefined;
  timestamp: string | undefined;
  signature: string | undefined;
}

export interface RecordedBotCenterEvent {
  webhookId: string;
  receivedAt: string;
  event: BotCenterWebhookEvent;
}

export interface RecordedBotCenterCallback {
  webhookId: string;
  receivedAt: string;
  action: BotCenterBotAction;
  payload: BotCenterBotCallbackRequest;
}

@Injectable()
export class BotCenterWebhooksService {
  private readonly logger = getLogger('botcenter-webhooks');
  private readonly processedIds = new Map<string, number>();
  private readonly recentEvents: RecordedBotCenterEvent[] = [];
  private readonly recentCallbacks: RecordedBotCenterCallback[] = [];

  constructor(
    @Inject(APP_CONFIG) private readonly config: AppConfig,
    @Optional() private readonly whatsapp?: BotCenterWhatsappService,
  ) {}

  /**
   * Verifies the HMAC-SHA256 signature using `BOTCENTER_WEBHOOK_SECRET` and processes an incoming
   * BotCenter event (`message.received`, `message.status`, `conversation.transitioned`, `instance.status`).
   */
  async handleWebhookEvent(
    rawBody: string | Buffer | undefined,
    headers: SignatureHeaders,
    event: BotCenterWebhookEvent,
    nowMs = Date.now(),
  ): Promise<BotCenterWebhookAckResponse> {
    const secret = this.config.BOTCENTER_WEBHOOK_SECRET;
    this.assertValidSignature(
      rawBody,
      headers,
      secret,
      Math.floor(nowMs / 1000),
      '/webhooks/botcenter',
    );

    const dedupeKey = `event:${headers.webhookId ?? event.id}`;
    if (this.isDuplicate(dedupeKey, nowMs)) {
      this.logger.info(
        { eventId: event.id, webhookId: headers.webhookId, type: event.type },
        'botcenter webhook event deduplicated',
      );
      return {
        received: true,
        eventId: event.id,
        type: event.type,
        deduplicated: true,
        ...(event.type === 'conversation.transitioned' ? { handoff: event.data.handoff } : {}),
      };
    }

    this.markProcessed(dedupeKey, nowMs);
    this.recordEvent({
      webhookId: headers.webhookId ?? event.id,
      receivedAt: new Date(nowMs).toISOString(),
      event,
    });

    switch (event.type) {
      case 'message.received': {
        if (this.whatsapp) {
          const eligibility = await this.whatsapp.checkEligibility(
            event.data.external_ref,
            event.data.from,
          );
          if (!eligibility.eligible) {
            this.logger.warn(
              {
                eventId: event.id,
                instanceId: event.data.instance_id,
                externalRef: event.data.external_ref,
                from: maskPhone(event.data.from),
                ignored: eligibility.reason,
              },
              'botcenter inbound message ignored due to bot disabled or contact not eligible',
            );
          }
        }
        this.logger.info(
          {
            eventId: event.id,
            instanceId: event.data.instance_id,
            externalRef: event.data.external_ref,
            messageId: event.data.message_id,
            messageType: event.data.type,
            conversationId: event.data.conversation_id,
          },
          'botcenter inbound message received',
        );
        return {
          received: true,
          eventId: event.id,
          type: event.type,
          deduplicated: false,
        };
      }
      case 'message.status': {
        const logContext = {
          eventId: event.id,
          instanceId: event.data.instance_id,
          externalRef: event.data.external_ref,
          messageId: event.data.message_id,
          status: event.data.status,
          failureReason: event.data.failure_reason,
        };
        if (event.data.status === 'failed') {
          this.logger.warn(
            { ...logContext, alert: 'botcenter.message_failed' },
            'botcenter outbound message delivery failed',
          );
        } else {
          this.logger.info(logContext, 'botcenter outbound message status updated');
        }
        return {
          received: true,
          eventId: event.id,
          type: event.type,
          deduplicated: false,
        };
      }
      case 'conversation.transitioned': {
        const logContext = {
          eventId: event.id,
          instanceId: event.data.instance_id,
          externalRef: event.data.external_ref,
          conversationId: event.data.conversation_id,
          botId: event.data.bot_id,
          botVersion: event.data.bot_version,
          fromState: event.data.from_state,
          toState: event.data.to_state,
          trigger: event.data.trigger,
          handoff: event.data.handoff,
        };
        if (event.data.handoff) {
          this.logger.info(
            { ...logContext, alert: 'botcenter.conversation_handoff' },
            'botcenter conversation handed off to personal trainer',
          );
        } else {
          this.logger.info(logContext, 'botcenter conversation state transitioned');
        }
        return {
          received: true,
          eventId: event.id,
          type: event.type,
          deduplicated: false,
          handoff: event.data.handoff,
        };
      }
      case 'instance.status': {
        this.whatsapp?.syncInstanceStatusFromWebhook({
          instanceId: event.data.instance_id,
          externalRef: event.data.external_ref,
          status: event.data.status,
          phoneMasked: event.data.phone_masked,
        });
        const logContext = {
          eventId: event.id,
          instanceId: event.data.instance_id,
          externalRef: event.data.external_ref,
          status: event.data.status,
          previousStatus: event.data.previous_status,
          phoneMasked: event.data.phone_masked,
        };
        if (event.data.status === 'disconnected' || event.data.status === 'banned') {
          this.logger.warn(
            { ...logContext, alert: `botcenter.instance_${event.data.status}` },
            'botcenter whatsapp instance disconnected or banned',
          );
        } else {
          this.logger.info(logContext, 'botcenter whatsapp instance status changed');
        }
        return {
          received: true,
          eventId: event.id,
          type: event.type,
          deduplicated: false,
        };
      }
    }
  }

  /**
   * Verifies the HMAC-SHA256 signature using `BOTCENTER_BOT_SIGNING_SECRET` (or `BOTCENTER_WEBHOOK_SECRET` fallback)
   * and processes a BotCenter `call_webhook` bot action (`workout-request` or `schedule-evaluation`).
   */
  async handleBotCallback(
    action: BotCenterBotAction,
    rawBody: string | Buffer | undefined,
    headers: SignatureHeaders,
    payload: BotCenterBotCallbackRequest,
    nowMs = Date.now(),
  ): Promise<BotCenterBotCallbackAckResponse> {
    const secret = this.config.BOTCENTER_BOT_SIGNING_SECRET ?? this.config.BOTCENTER_WEBHOOK_SECRET;
    this.assertValidSignature(
      rawBody,
      headers,
      secret,
      Math.floor(nowMs / 1000),
      `/webhooks/botcenter/${action}`,
    );

    const callId = headers.webhookId ?? `${payload.conversation_id}:${action}:${payload.state}`;
    const dedupeKey = `callback:${action}:${callId}`;
    if (this.isDuplicate(dedupeKey, nowMs)) {
      this.logger.info(
        {
          action,
          webhookId: headers.webhookId,
          conversationId: payload.conversation_id,
          externalRef: payload.external_ref,
        },
        'botcenter bot callback deduplicated',
      );
      return {
        received: true,
        action,
        conversationId: payload.conversation_id,
        deduplicated: true,
      };
    }

    this.markProcessed(dedupeKey, nowMs);
    this.recordCallback({
      webhookId: callId,
      receivedAt: new Date(nowMs).toISOString(),
      action,
      payload,
    });

    if (this.whatsapp) {
      const eligibility = await this.whatsapp.checkEligibility(
        payload.external_ref,
        payload.contact,
      );
      if (!eligibility.eligible) {
        const ignored: BotCenterIgnoredReason =
          (eligibility.reason as BotCenterIgnoredReason) ?? 'BOT_DISABLED';
        this.logger.warn(
          {
            action,
            webhookId: headers.webhookId,
            conversationId: payload.conversation_id,
            instanceId: payload.instance_id,
            externalRef: payload.external_ref,
            contact: maskPhone(payload.contact),
            ignored,
          },
          'botcenter bot callback ignored due to bot disabled or contact not eligible',
        );
        return {
          received: true,
          action,
          conversationId: payload.conversation_id,
          deduplicated: false,
          ignored,
        };
      }
    }

    this.logger.info(
      {
        action,
        webhookId: headers.webhookId,
        conversationId: payload.conversation_id,
        instanceId: payload.instance_id,
        externalRef: payload.external_ref,
        botId: payload.bot_id,
        botVersion: payload.bot_version,
        state: payload.state,
        variables: payload.variables,
      },
      'botcenter bot callback processed',
    );

    return {
      received: true,
      action,
      conversationId: payload.conversation_id,
      deduplicated: false,
    };
  }

  /**
   * Verifies the HMAC-SHA256 signature using `BOTCENTER_BOT_SIGNING_SECRET` (or `BOTCENTER_WEBHOOK_SECRET` fallback)
   * and evaluates whether the contact is eligible to converse with the tenant bot.
   */
  async handleEligibility(
    rawBody: string | Buffer | undefined,
    headers: SignatureHeaders,
    payload: BotCenterEligibilityRequest,
    nowMs = Date.now(),
  ): Promise<BotCenterEligibilityResponse> {
    const secret = this.config.BOTCENTER_BOT_SIGNING_SECRET ?? this.config.BOTCENTER_WEBHOOK_SECRET;
    this.assertValidSignature(
      rawBody,
      headers,
      secret,
      Math.floor(nowMs / 1000),
      '/webhooks/botcenter/eligibility',
    );

    if (!this.whatsapp) {
      return { eligible: false, reason: 'BOT_DISABLED' };
    }

    return this.whatsapp.checkEligibility(payload.external_ref, payload.contact);
  }

  getRecentEvents(): readonly RecordedBotCenterEvent[] {
    return this.recentEvents;
  }

  getRecentCallbacks(): readonly RecordedBotCenterCallback[] {
    return this.recentCallbacks;
  }

  private assertValidSignature(
    rawBody: string | Buffer | undefined,
    headers: SignatureHeaders,
    secret: string | undefined,
    nowSeconds: number,
    path: string,
  ): void {
    const verification = verifyBotCenterWebhookDetailed({
      rawBody,
      signatureHeader: headers.signature,
      timestampHeader: headers.timestamp,
      secret,
      nowSeconds,
    });

    if (!verification.valid) {
      this.logger.warn(
        {
          path,
          webhookId: headers.webhookId,
          reason: verification.reason,
        },
        'botcenter webhook signature verification failed',
      );
      throw new UnauthenticatedError(
        `Invalid BotCenter webhook signature (${verification.reason})`,
      );
    }
  }

  private isDuplicate(key: string, nowMs: number): boolean {
    this.evictExpired(nowMs);
    const expiresAt = this.processedIds.get(key);
    if (expiresAt === undefined) return false;
    if (expiresAt <= nowMs) {
      this.processedIds.delete(key);
      return false;
    }
    return true;
  }

  private markProcessed(key: string, nowMs: number): void {
    if (this.processedIds.size >= MAX_DEDUPE_ENTRIES) {
      const oldestKey = this.processedIds.keys().next().value;
      if (oldestKey !== undefined) this.processedIds.delete(oldestKey);
    }
    this.processedIds.set(key, nowMs + DEDUPE_TTL_MS);
  }

  private evictExpired(nowMs: number): void {
    for (const [key, expiresAt] of this.processedIds) {
      if (expiresAt <= nowMs) {
        this.processedIds.delete(key);
      } else {
        // Map preserves insertion order; stop once we reach non-expired entries.
        break;
      }
    }
  }

  private recordEvent(entry: RecordedBotCenterEvent): void {
    if (this.recentEvents.length >= MAX_RECENT_RECORDS) {
      this.recentEvents.shift();
    }
    this.recentEvents.push(entry);
  }

  private recordCallback(entry: RecordedBotCenterCallback): void {
    if (this.recentCallbacks.length >= MAX_RECENT_RECORDS) {
      this.recentCallbacks.shift();
    }
    this.recentCallbacks.push(entry);
  }
}
