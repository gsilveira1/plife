import { describe, expect, it } from 'vitest';
import {
  AdminTenantWhatsappConfig,
  BotCenterBotCallbackAckResponse,
  BotCenterBotCallbackRequest,
  BotCenterEligibilityRequest,
  BotCenterEligibilityResponse,
  BotCenterWebhookAckResponse,
  BotCenterWebhookEvent,
  BotCenterWebhookSecret,
  ConnectWhatsappInstanceRequest,
  ConnectWhatsappInstanceResponse,
  PublishWhatsappBotResponse,
  SendClientWhatsappMessageRequest,
  SendClientWhatsappMessageResponse,
  SetWhatsappBotRequest,
  SetWhatsappBotResponse,
  TenantWhatsappStatus,
  UpdateTenantWhatsappRequest,
  UpdateWhatsappPlatformConfigRequest,
  WHATSAPP_BLOCK_REASONS,
  WhatsappBlockReason,
  WhatsappByPlan,
  WhatsappPlatformConfig,
} from './botcenter.js';
import { ClientPaymentStatus } from './enums.js';
import { ErrorCode } from './common.js';
import { DEFAULT_WHATSAPP_BY_PLAN } from './enums.js';

const SAMPLE_UUID = '01928f3e-8a3b-7c4d-9e5f-0123456789ab';
const SAMPLE_INSTANCE_ID = '01a198f8-c9fb-75ad-8d2c-36ab0d7dd6c7';
const SAMPLE_TIME = '2026-11-01T22:00:00.000Z';

describe('BotCenter contracts', () => {
  it('validates a whsec_ webhook secret and rejects invalid formats', () => {
    expect(
      BotCenterWebhookSecret.safeParse('whsec_WTW66VU6wJyGiWIqF4dFxfIUjhOv_bPvDJNXbRhpW6M').success,
    ).toBe(true);
    expect(BotCenterWebhookSecret.safeParse('whsec_short').success).toBe(false);
    expect(
      BotCenterWebhookSecret.safeParse('invalid_prefix_12345678901234567890123456789').success,
    ).toBe(false);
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

  it('defines DEFAULT_WHATSAPP_BY_PLAN and WhatsApp ErrorCodes', () => {
    expect(DEFAULT_WHATSAPP_BY_PLAN).toEqual({
      FREE: false,
      START: false,
      PRO: true,
      STUDIO: true,
    });
    expect(ErrorCode.safeParse('WHATSAPP_FEATURE_DISABLED').success).toBe(true);
    expect(ErrorCode.safeParse('WHATSAPP_INSTANCE_NOT_READY').success).toBe(true);
    expect(ErrorCode.safeParse('WHATSAPP_CLIENT_PHONE_INVALID').success).toBe(true);
    expect(ErrorCode.safeParse('WHATSAPP_UNAVAILABLE').success).toBe(true);
  });

  it('validates platform and per-tenant WhatsApp governance schemas', () => {
    expect(
      WhatsappByPlan.safeParse({ FREE: false, START: false, PRO: true, STUDIO: true }).success,
    ).toBe(true);
    expect(
      WhatsappPlatformConfig.safeParse({
        whatsappByPlan: DEFAULT_WHATSAPP_BY_PLAN,
        whatsappPriceCents: 4990,
      }).success,
    ).toBe(true);
    expect(
      UpdateWhatsappPlatformConfigRequest.safeParse({
        whatsappByPlan: DEFAULT_WHATSAPP_BY_PLAN,
      }).success,
    ).toBe(true);
    expect(
      AdminTenantWhatsappConfig.safeParse({
        tenantId: SAMPLE_UUID,
        plan: 'START',
        planIncluded: false,
        override: true,
        enabled: true,
        instanceId: SAMPLE_INSTANCE_ID,
        externalRef: `tenant_${SAMPLE_UUID}`,
        instanceStatus: 'connected',
        phoneMasked: '5511*****4321',
        botPublished: true,
        updatedAt: SAMPLE_TIME,
      }).success,
    ).toBe(true);
    expect(
      UpdateTenantWhatsappRequest.safeParse({
        enabled: true,
        reason: 'Purchased WhatsApp add-on subscription',
      }).success,
    ).toBe(true);
    expect(
      UpdateTenantWhatsappRequest.safeParse({
        enabled: null,
        reason: 'no',
      }).success,
    ).toBe(false);
  });

  it('validates tenant WhatsApp status, instance connection, bot publish, and outbound messaging schemas', () => {
    expect(
      TenantWhatsappStatus.safeParse({
        enabled: true,
        plan: 'PRO',
        planIncluded: true,
        override: null,
        priceCents: 4990,
        botcenterConfigured: true,
        instanceId: SAMPLE_INSTANCE_ID,
        externalRef: `tenant_${SAMPLE_UUID}`,
        instanceStatus: 'connected',
        phoneMasked: '5511*****4321',
        botPublished: true,
        rateLimitPerMinute: 20,
      }).success,
    ).toBe(true);

    const connectReq = ConnectWhatsappInstanceRequest.parse({});
    expect(connectReq.method).toBe('qrcode');

    expect(
      ConnectWhatsappInstanceResponse.safeParse({
        instanceId: SAMPLE_INSTANCE_ID,
        status: 'connecting',
        eventsUrl: 'http://localhost:13000/v1/instances/123/events',
        pairingCode: null,
      }).success,
    ).toBe(true);

    expect(
      PublishWhatsappBotResponse.safeParse({
        botId: 'personallife-assistant',
        instanceId: SAMPLE_INSTANCE_ID,
        published: true,
      }).success,
    ).toBe(true);

    const msgReq = SendClientWhatsappMessageRequest.parse({
      kind: 'MAGIC_LINK',
      url: 'https://app.personallife.com.br/l/abc123',
    });
    expect(msgReq.kind).toBe('MAGIC_LINK');

    expect(
      SendClientWhatsappMessageResponse.safeParse({
        messageId: SAMPLE_UUID,
        status: 'queued',
        to: '5511987654321',
        clientId: SAMPLE_UUID,
        kind: 'MAGIC_LINK',
        text: 'Olá! Acesse seu treino: https://app.personallife.com.br/l/abc123',
      }).success,
    ).toBe(true);
  });

  it('validates the bot toggle request/response', () => {
    expect(SetWhatsappBotRequest.safeParse({ enabled: false }).success).toBe(true);
    expect(SetWhatsappBotRequest.safeParse({}).success).toBe(false);
    expect(SetWhatsappBotRequest.safeParse({ enabled: 'yes' }).success).toBe(false);
    expect(
      SetWhatsappBotResponse.safeParse({
        botId: `personallife-assistant-${SAMPLE_UUID}`,
        instanceId: SAMPLE_INSTANCE_ID,
        enabled: true,
      }).success,
    ).toBe(true);
  });

  it('exposes the recipient block reasons and the client payment status', () => {
    expect(WHATSAPP_BLOCK_REASONS).toEqual([
      'NOT_IN_PORTFOLIO',
      'CLIENT_INACTIVE',
      'CLIENT_OVERDUE',
    ]);
    expect(WhatsappBlockReason.safeParse('CLIENT_OVERDUE').success).toBe(true);
    expect(WhatsappBlockReason.safeParse('BOT_DISABLED').success).toBe(false);
    expect(ClientPaymentStatus.options).toEqual(['CURRENT', 'OVERDUE']);
  });

  it('accepts the BotCenter eligibility call body and a fail-closed response', () => {
    const body = BotCenterEligibilityRequest.parse({
      conversation_id: SAMPLE_UUID,
      instance_id: SAMPLE_INSTANCE_ID,
      external_ref: `tenant_${SAMPLE_UUID}`,
      contact: '5511987654321',
      state: 'verificar_carteira',
      variables: {},
      message: { type: 'text', text: 'oi' },
    });
    expect(body.contact).toBe('5511987654321');
    expect(BotCenterEligibilityRequest.safeParse({ ...body, contact: 'abc' }).success).toBe(false);

    expect(BotCenterEligibilityResponse.safeParse({ eligible: true, reason: null }).success).toBe(
      true,
    );
    expect(
      BotCenterEligibilityResponse.safeParse({ eligible: false, reason: 'BOT_DISABLED' }).success,
    ).toBe(true);
    expect(
      BotCenterEligibilityResponse.safeParse({ eligible: false, reason: 'NOPE' }).success,
    ).toBe(false);
  });

  it('allows an ignored reason on the bot callback ack', () => {
    const ack = {
      received: true,
      action: 'workout-request',
      conversationId: SAMPLE_UUID,
      deduplicated: false,
    };
    expect(BotCenterBotCallbackAckResponse.safeParse(ack).success).toBe(true);
    expect(
      BotCenterBotCallbackAckResponse.safeParse({ ...ack, ignored: 'CLIENT_OVERDUE' }).success,
    ).toBe(true);
    expect(
      BotCenterBotCallbackAckResponse.safeParse({ ...ack, ignored: 'BOT_DISABLED' }).success,
    ).toBe(true);
    expect(BotCenterBotCallbackAckResponse.safeParse({ ...ack, ignored: 'X' }).success).toBe(false);
  });
});
