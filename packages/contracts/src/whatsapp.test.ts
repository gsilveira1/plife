import { describe, expect, it } from 'vitest';
import { ErrorCode } from './common.js';
import { ClientPaymentStatus, DEFAULT_WHATSAPP_BY_PLAN } from './enums.js';
import {
  AdminTenantWhatsappConfig,
  ConnectWhatsappInstanceRequest,
  SendClientWhatsappMessageRequest,
  SendClientWhatsappMessageResponse,
  TenantWhatsappStatus,
  UpdateTenantWhatsappRequest,
  UpdateWhatsappPlatformConfigRequest,
  WHATSAPP_BLOCK_REASONS,
  WhatsappBlockReason,
  WhatsappByPlan,
  WhatsappConnectionDto,
  WhatsappPlatformConfig,
} from './whatsapp.js';

const SAMPLE_UUID = '01928f3e-8a3b-7c4d-9e5f-0123456789ab';
const SAMPLE_INSTANCE_ID = '01a198f8-c9fb-75ad-8d2c-36ab0d7dd6c7';
const SAMPLE_TIME = '2026-11-01T22:00:00.000Z';

describe('WhatsApp contracts', () => {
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
        instanceStatus: 'connected',
        phoneMasked: '5511*****4321',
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

  it('validates tenant WhatsApp status, instance connection, and outbound messaging schemas', () => {
    expect(
      TenantWhatsappStatus.safeParse({
        enabled: true,
        plan: 'PRO',
        planIncluded: true,
        override: null,
        priceCents: 4990,
        configured: true,
        instanceId: SAMPLE_INSTANCE_ID,
        instanceStatus: 'connected',
        phoneMasked: '5511*****4321',
      }).success,
    ).toBe(true);

    expect(ConnectWhatsappInstanceRequest.safeParse({ method: 'qrcode' }).success).toBe(true);
    expect(ConnectWhatsappInstanceRequest.safeParse({}).success).toBe(false);
    const noPhone = ConnectWhatsappInstanceRequest.safeParse({ method: 'pairing_code' });
    expect(noPhone.error?.issues[0]?.path).toEqual(['phone']);

    expect(
      WhatsappConnectionDto.safeParse({
        instanceId: SAMPLE_INSTANCE_ID,
        status: 'connecting',
        qrCode: '2@abc',
        pairingCode: null,
      }).success,
    ).toBe(true);

    const msgReq = SendClientWhatsappMessageRequest.parse({
      kind: 'MAGIC_LINK',
      url: 'https://app.personallife.com.br/l/abc123',
    });
    expect(msgReq.kind).toBe('MAGIC_LINK');

    expect(
      SendClientWhatsappMessageResponse.safeParse({
        messageId: '3EB0C767D097B7C7C030',
        status: 'queued',
        to: '5511987654321',
        clientId: SAMPLE_UUID,
        kind: 'MAGIC_LINK',
        text: 'Olá! Acesse seu treino: https://app.personallife.com.br/l/abc123',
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
});
