import { describe, expect, it } from 'vitest';
import {
  BotCenterBotCallbackAckResponse,
  BotCenterBotCallbackRequest,
  BotCenterWebhookAckResponse,
  BotCenterWebhookEvent,
  BotCenterWebhookSecret,
} from './botcenter.js';

const SAMPLE_UUID = '01928f3e-8a3b-7c4d-9e5f-0123456789ab';
const SAMPLE_INSTANCE_ID = '01a198f8-c9fb-75ad-8d2c-36ab0d7dd6c7';
const SAMPLE_TIME = '2026-11-01T22:00:00.000Z';

describe('BotCenter contracts', () => {
  it('validates a whsec_ webhook secret and rejects invalid formats', () => {
    expect(
      BotCenterWebhookSecret.safeParse('whsec_WTW66VU6wJyGiWIqF4dFxfIUjhOv_bPvDJNXbRhpW6M').success,
    ).toBe(true);
    expect(BotCenterWebhookSecret.safeParse('whsec_short').success).toBe(false);
    expect(BotCenterWebhookSecret.safeParse('invalid_prefix_12345678901234567890123456789').success).toBe(
      false,
    );
  });

  it('validates message.received webhook events', () => {
    const parsed = BotCenterWebhookEvent.safeParse({
      id: SAMPLE_UUID,
      type: 'message.received',
      created_at: SAMPLE_TIME,
      data: {
        instance_id: SAMPLE_INSTANCE_ID,
        external_ref: 'trainer_123',
        message_id: SAMPLE_UUID,
        from: '5511987654321',
        type: 'button_reply',
        button_id: 'ver_treino',
        text: 'Meu Treino de Hoje',
        conversation_id: SAMPLE_UUID,
      },
    });
    expect(parsed.success).toBe(true);
  });

  it('validates message.status webhook events', () => {
    const parsed = BotCenterWebhookEvent.safeParse({
      id: SAMPLE_UUID,
      type: 'message.status',
      created_at: SAMPLE_TIME,
      data: {
        instance_id: SAMPLE_INSTANCE_ID,
        external_ref: 'trainer_123',
        message_id: SAMPLE_UUID,
        status: 'delivered',
        failure_reason: null,
      },
    });
    expect(parsed.success).toBe(true);
  });

  it('validates conversation.transitioned webhook events with handoff', () => {
    const parsed = BotCenterWebhookEvent.safeParse({
      id: SAMPLE_UUID,
      type: 'conversation.transitioned',
      created_at: SAMPLE_TIME,
      data: {
        instance_id: SAMPLE_INSTANCE_ID,
        external_ref: 'trainer_123',
        conversation_id: SAMPLE_UUID,
        contact: '5511987654321',
        bot_id: 'personallife',
        bot_version: 2,
        from_state: 'boas_vindas',
        to_state: 'atendimento_humano',
        trigger: 'inbound',
        handoff: true,
      },
    });
    expect(parsed.success).toBe(true);
  });

  it('validates instance.status webhook events', () => {
    const parsed = BotCenterWebhookEvent.safeParse({
      id: SAMPLE_UUID,
      type: 'instance.status',
      created_at: SAMPLE_TIME,
      data: {
        instance_id: SAMPLE_INSTANCE_ID,
        external_ref: 'trainer_123',
        status: 'disconnected',
        previous_status: 'connected',
        phone_masked: '5511*****4321',
      },
    });
    expect(parsed.success).toBe(true);
  });

  it('validates BotCenterBotCallbackRequest and ack responses', () => {
    const callback = BotCenterBotCallbackRequest.safeParse({
      conversation_id: SAMPLE_UUID,
      instance_id: SAMPLE_INSTANCE_ID,
      external_ref: 'trainer_123',
      contact: '5511987654321',
      bot_id: 'personallife',
      bot_version: 2,
      state: 'consultar_treino',
      variables: { intencao: 'ver_treino' },
    });
    expect(callback.success).toBe(true);

    expect(
      BotCenterWebhookAckResponse.safeParse({
        received: true,
        eventId: SAMPLE_UUID,
        type: 'conversation.transitioned',
        deduplicated: false,
        handoff: true,
      }).success,
    ).toBe(true);

    expect(
      BotCenterBotCallbackAckResponse.safeParse({
        received: true,
        action: 'workout-request',
        conversationId: SAMPLE_UUID,
        deduplicated: false,
      }).success,
    ).toBe(true);
  });
});
