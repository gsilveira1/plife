import { describe, expect, it } from 'vitest';
import type {
  BotCenterBotCallbackRequest,
  BotCenterWebhookEvent,
} from '@personallife/contracts';
import type { Request } from 'express';
import { UnauthenticatedError } from '../common/errors/domain-error';
import type { AppConfig } from '../config/app-config';
import {
  signBotCenterWebhook,
  verifyBotCenterWebhook,
  verifyBotCenterWebhookDetailed,
} from './botcenter-signature';
import { BotCenterWebhooksController } from './botcenter-webhooks.controller';
import type { RequestWithRawBody } from './botcenter-webhooks.controller';
import { BotCenterWebhooksService } from './botcenter-webhooks.service';

const WEBHOOK_SECRET = 'whsec_WTW66VU6wJyGiWIqF4dFxfIUjhOv_bPvDJNXbRhpW6M';
const BOT_SECRET = 'whsec_iGsryevBy4dVcENRvx2y2HYf23WWzx5yoj-8UNW4wWE';
const ROTATED_SECRET = 'whsec_9a8b7c6d5e4f3a2b1c0d9e8f7a6b5c4d3e2f1a0b9c8';
const NOW_SECONDS = 1_762_034_400;
const NOW_MS = NOW_SECONDS * 1000;
const EVENT_ID = '01928f3e-8a3b-7c4d-9e5f-0123456789ab';
const INSTANCE_ID = '01a198f8-c9fb-75ad-8d2c-36ab0d7dd6c7';
const CONVERSATION_ID = '01928f3e-9999-7c4d-9e5f-0123456789ab';

function createService(
  overrides: Partial<Pick<AppConfig, 'BOTCENTER_WEBHOOK_SECRET' | 'BOTCENTER_BOT_SIGNING_SECRET'>> = {},
): BotCenterWebhooksService {
  const config = {
    BOTCENTER_WEBHOOK_SECRET: WEBHOOK_SECRET,
    BOTCENTER_BOT_SIGNING_SECRET: BOT_SECRET,
    ...overrides,
  } as AppConfig;
  return new BotCenterWebhooksService(config);
}

describe('verifyBotCenterWebhook (HMAC-SHA256)', () => {
  const rawBody = JSON.stringify({ id: EVENT_ID, type: 'message.status' });

  it('verifies a valid v1 HMAC-SHA256 signature over string and Buffer bodies', () => {
    const sig = signBotCenterWebhook(WEBHOOK_SECRET, NOW_SECONDS, rawBody);
    expect(
      verifyBotCenterWebhook(rawBody, sig, String(NOW_SECONDS), WEBHOOK_SECRET, NOW_SECONDS),
    ).toBe(true);
    expect(
      verifyBotCenterWebhook(
        Buffer.from(rawBody, 'utf8'),
        sig,
        String(NOW_SECONDS),
        WEBHOOK_SECRET,
        NOW_SECONDS,
      ),
    ).toBe(true);
  });

  it('supports multiple v1= signatures during the 24h secret rotation window (space or comma separated)', () => {
    const oldSig = signBotCenterWebhook(WEBHOOK_SECRET, NOW_SECONDS, rawBody);
    const newSig = signBotCenterWebhook(ROTATED_SECRET, NOW_SECONDS, rawBody);

    expect(
      verifyBotCenterWebhook(
        rawBody,
        `${newSig} ${oldSig}`,
        String(NOW_SECONDS),
        WEBHOOK_SECRET,
        NOW_SECONDS,
      ),
    ).toBe(true);
    expect(
      verifyBotCenterWebhook(
        rawBody,
        `${oldSig},${newSig}`,
        String(NOW_SECONDS),
        ROTATED_SECRET,
        NOW_SECONDS,
      ),
    ).toBe(true);
  });

  it('rejects replay attempts outside the 300-second tolerance window', () => {
    const sig = signBotCenterWebhook(WEBHOOK_SECRET, NOW_SECONDS - 301, rawBody);
    expect(
      verifyBotCenterWebhookDetailed({
        rawBody,
        signatureHeader: sig,
        timestampHeader: String(NOW_SECONDS - 301),
        secret: WEBHOOK_SECRET,
        nowSeconds: NOW_SECONDS,
      }),
    ).toEqual({ valid: false, reason: 'timestamp_out_of_tolerance' });

    const futureSig = signBotCenterWebhook(WEBHOOK_SECRET, NOW_SECONDS + 301, rawBody);
    expect(
      verifyBotCenterWebhook(
        rawBody,
        futureSig,
        String(NOW_SECONDS + 301),
        WEBHOOK_SECRET,
        NOW_SECONDS,
      ),
    ).toBe(false);
  });

  it('rejects tampered payloads, wrong secrets, missing headers, and malformed signatures', () => {
    const sig = signBotCenterWebhook(WEBHOOK_SECRET, NOW_SECONDS, rawBody);

    expect(
      verifyBotCenterWebhookDetailed({
        rawBody: `${rawBody} `,
        signatureHeader: sig,
        timestampHeader: String(NOW_SECONDS),
        secret: WEBHOOK_SECRET,
        nowSeconds: NOW_SECONDS,
      }),
    ).toEqual({ valid: false, reason: 'signature_mismatch' });

    expect(
      verifyBotCenterWebhookDetailed({
        rawBody,
        signatureHeader: sig,
        timestampHeader: String(NOW_SECONDS),
        secret: ROTATED_SECRET,
        nowSeconds: NOW_SECONDS,
      }),
    ).toEqual({ valid: false, reason: 'signature_mismatch' });

    expect(
      verifyBotCenterWebhookDetailed({
        rawBody,
        signatureHeader: undefined,
        timestampHeader: String(NOW_SECONDS),
        secret: WEBHOOK_SECRET,
        nowSeconds: NOW_SECONDS,
      }),
    ).toEqual({ valid: false, reason: 'missing_header' });

    expect(
      verifyBotCenterWebhookDetailed({
        rawBody,
        signatureHeader: sig,
        timestampHeader: 'not-a-timestamp',
        secret: WEBHOOK_SECRET,
        nowSeconds: NOW_SECONDS,
      }),
    ).toEqual({ valid: false, reason: 'invalid_timestamp' });

    expect(
      verifyBotCenterWebhookDetailed({
        rawBody,
        signatureHeader: 'v1=not_hex',
        timestampHeader: String(NOW_SECONDS),
        secret: WEBHOOK_SECRET,
        nowSeconds: NOW_SECONDS,
      }),
    ).toEqual({ valid: false, reason: 'malformed_signature' });

    expect(
      verifyBotCenterWebhookDetailed({
        rawBody,
        signatureHeader: sig,
        timestampHeader: String(NOW_SECONDS),
        secret: '',
        nowSeconds: NOW_SECONDS,
      }),
    ).toEqual({ valid: false, reason: 'missing_secret' });
  });
});

describe('BotCenterWebhooksService & BotCenterWebhooksController', () => {
  it('processes message.received, message.status, conversation.transitioned (handoff), and instance.status events', () => {
    const service = createService();

    const events: BotCenterWebhookEvent[] = [
      {
        id: '01928f3e-0001-7c4d-9e5f-0123456789ab',
        type: 'message.received',
        created_at: '2026-11-01T22:00:00.000Z',
        data: {
          instance_id: INSTANCE_ID,
          external_ref: 'trainer_1',
          message_id: '01928f3e-1111-7c4d-9e5f-0123456789ab',
          from: '5511987654321',
          type: 'text',
          text: 'Quero treinar',
          conversation_id: CONVERSATION_ID,
        },
      },
      {
        id: '01928f3e-0002-7c4d-9e5f-0123456789ab',
        type: 'message.status',
        created_at: '2026-11-01T22:00:01.000Z',
        data: {
          instance_id: INSTANCE_ID,
          external_ref: 'trainer_1',
          message_id: '01928f3e-2222-7c4d-9e5f-0123456789ab',
          status: 'failed',
          failure_reason: 'number_not_on_whatsapp',
        },
      },
      {
        id: '01928f3e-0003-7c4d-9e5f-0123456789ab',
        type: 'conversation.transitioned',
        created_at: '2026-11-01T22:00:02.000Z',
        data: {
          instance_id: INSTANCE_ID,
          external_ref: 'trainer_1',
          conversation_id: CONVERSATION_ID,
          contact: '5511987654321',
          bot_id: 'personallife',
          bot_version: 2,
          from_state: 'boas_vindas',
          to_state: 'atendimento_humano',
          trigger: 'inbound',
          handoff: true,
        },
      },
      {
        id: '01928f3e-0004-7c4d-9e5f-0123456789ab',
        type: 'instance.status',
        created_at: '2026-11-01T22:00:03.000Z',
        data: {
          instance_id: INSTANCE_ID,
          external_ref: 'trainer_1',
          status: 'disconnected',
          previous_status: 'connected',
          phone_masked: '5511*****4321',
        },
      },
    ];

    for (const event of events) {
      const raw = Buffer.from(JSON.stringify(event), 'utf8');
      const signature = signBotCenterWebhook(WEBHOOK_SECRET, NOW_SECONDS, raw);
      const res = service.handleWebhookEvent(
        raw,
        { webhookId: event.id, timestamp: String(NOW_SECONDS), signature },
        event,
        NOW_MS,
      );
      expect(res.received).toBe(true);
      expect(res.deduplicated).toBe(false);
      expect(res.eventId).toBe(event.id);
      if (event.type === 'conversation.transitioned') {
        expect(res.handoff).toBe(true);
      }
    }

    expect(service.getRecentEvents()).toHaveLength(4);
  });

  it('deduplicates repeated deliveries with the same Webhook-Id', () => {
    const service = createService();
    const event: BotCenterWebhookEvent = {
      id: EVENT_ID,
      type: 'message.status',
      created_at: '2026-11-01T22:00:00.000Z',
      data: {
        instance_id: INSTANCE_ID,
        external_ref: 'trainer_1',
        message_id: EVENT_ID,
        status: 'delivered',
        failure_reason: null,
      },
    };
    const raw = JSON.stringify(event);
    const signature = signBotCenterWebhook(WEBHOOK_SECRET, NOW_SECONDS, raw);

    const first = service.handleWebhookEvent(
      raw,
      { webhookId: EVENT_ID, timestamp: String(NOW_SECONDS), signature },
      event,
      NOW_MS,
    );
    const second = service.handleWebhookEvent(
      raw,
      { webhookId: EVENT_ID, timestamp: String(NOW_SECONDS), signature },
      event,
      NOW_MS + 5000,
    );

    expect(first.deduplicated).toBe(false);
    expect(second.deduplicated).toBe(true);
    expect(service.getRecentEvents()).toHaveLength(1);
  });

  it('throws UnauthenticatedError (401) when the signature is invalid', () => {
    const service = createService();
    const event: BotCenterWebhookEvent = {
      id: EVENT_ID,
      type: 'message.status',
      created_at: '2026-11-01T22:00:00.000Z',
      data: {
        instance_id: INSTANCE_ID,
        external_ref: 'trainer_1',
        message_id: EVENT_ID,
        status: 'sent',
        failure_reason: null,
      },
    };
    const raw = JSON.stringify(event);
    const wrongSignature = signBotCenterWebhook(BOT_SECRET, NOW_SECONDS, raw);

    expect(() =>
      service.handleWebhookEvent(
        raw,
        { webhookId: EVENT_ID, timestamp: String(NOW_SECONDS), signature: wrongSignature },
        event,
        NOW_MS,
      ),
    ).toThrow(UnauthenticatedError);
  });

  it('processes workout-request and schedule-evaluation bot callbacks signed with BOTCENTER_BOT_SIGNING_SECRET', () => {
    const service = createService();
    const controller = new BotCenterWebhooksController(service);
    const nowSec = Math.floor(Date.now() / 1000);

    const payload: BotCenterBotCallbackRequest = {
      conversation_id: CONVERSATION_ID,
      instance_id: INSTANCE_ID,
      external_ref: 'trainer_1',
      contact: '5511987654321',
      bot_id: 'personallife',
      bot_version: 2,
      state: 'consultar_treino',
      variables: { intencao: 'ver_treino' },
    };
    const rawBuf = Buffer.from(JSON.stringify(payload), 'utf8');
    const sig = signBotCenterWebhook(BOT_SECRET, nowSec, rawBuf);

    const req = {
      rawBody: rawBuf,
      header: (name: string) => {
        if (name === 'Webhook-Id') return '01928f3e-aaaa-7c4d-9e5f-0123456789ab';
        if (name === 'Webhook-Timestamp') return String(nowSec);
        if (name === 'Webhook-Signature') return sig;
        return undefined;
      },
    } as unknown as RequestWithRawBody & Request;

    const workoutRes = controller.receiveWorkoutRequest(req, payload);
    expect(workoutRes).toEqual({
      received: true,
      action: 'workout-request',
      conversationId: CONVERSATION_ID,
      deduplicated: false,
    });

    const evalRes = controller.receiveScheduleEvaluation(req, {
      ...payload,
      state: 'agendar_avaliacao',
    });
    expect(evalRes).toEqual({
      received: true,
      action: 'schedule-evaluation',
      conversationId: CONVERSATION_ID,
      deduplicated: false,
    });

    expect(service.getRecentCallbacks()).toHaveLength(2);
  });
});
