import { describe, expect, it, vi } from 'vitest';
import type {
  BotCenterBotCallbackRequest,
  BotCenterWebhookEvent,
  Plan,
} from '@personallife/contracts';
import type { Request } from 'express';
import type { AuditEntryInput, AuditService } from '../audit/audit.service';
import type { UserPrincipal } from '../authz/principal';
import {
  ConflictError,
  DomainError,
  ForbiddenError,
  NotFoundError,
  UnauthenticatedError,
  ValidationError,
} from '../common/errors/domain-error';
import type { AppConfig } from '../config/app-config';
import type { PrismaService } from '../tenancy/prisma.service';
import { BotCenterClientService, buildPersonalLifeBotDefinition } from './botcenter-client.service';
import {
  signBotCenterWebhook,
  verifyBotCenterWebhook,
  verifyBotCenterWebhookDetailed,
} from './botcenter-signature';
import { BotCenterWebhooksController } from './botcenter-webhooks.controller';
import type { RequestWithRawBody } from './botcenter-webhooks.controller';
import { BotCenterWebhooksService } from './botcenter-webhooks.service';
import {
  AdminWhatsappController,
  BotCenterWhatsappController,
} from './botcenter-whatsapp.controller';
import {
  BotCenterWhatsappService,
  normalizeBrazilPhone,
  resolveWhatsappMessageText,
} from './botcenter-whatsapp.service';

import { ClientEligibilityPolicy } from './client-eligibility.policy';
import { tenantBotId } from './botcenter-whatsapp.service';

const WEBHOOK_SECRET = 'whsec_WTW66VU6wJyGiWIqF4dFxfIUjhOv_bPvDJNXbRhpW6M';
const BOT_SECRET = 'whsec_iGsryevBy4dVcENRvx2y2HYf23WWzx5yoj-8UNW4wWE';
const ROTATED_SECRET = 'whsec_9a8b7c6d5e4f3a2b1c0d9e8f7a6b5c4d3e2f1a0b9c8';
const NOW_SECONDS = 1_762_034_400;
const NOW_MS = NOW_SECONDS * 1000;
const EVENT_ID = '01928f3e-8a3b-7c4d-9e5f-0123456789ab';
const INSTANCE_ID = '01a198f8-c9fb-75ad-8d2c-36ab0d7dd6c7';
const CONVERSATION_ID = '01928f3e-9999-7c4d-9e5f-0123456789ab';
const TENANT_ID = '01928f3e-7777-7c4d-9e5f-0123456789ab';
const CLIENT_ID = '01928f3e-5555-7c4d-9e5f-0123456789ab';
const ADMIN_USER_ID = '01928f3e-1111-7c4d-9e5f-0123456789ab';
const TRAINER_USER_ID = '01928f3e-2222-7c4d-9e5f-0123456789ab';

function createService(
  overrides: Partial<
    Pick<AppConfig, 'BOTCENTER_WEBHOOK_SECRET' | 'BOTCENTER_BOT_SIGNING_SECRET'>
  > = {},
  whatsapp?: BotCenterWhatsappService,
): BotCenterWebhooksService {
  const config = {
    BOTCENTER_WEBHOOK_SECRET: WEBHOOK_SECRET,
    BOTCENTER_BOT_SIGNING_SECRET: BOT_SECRET,
    ...overrides,
  } as AppConfig;
  return new BotCenterWebhooksService(config, whatsapp);
}

function createWhatsappTestHarness(options?: {
  plan?: Plan;
  botcenterConfigured?: boolean;
  clientPhone?: string | null;
  clientTrainerId?: string;
}) {
  const platformConfigRows = new Map<string, unknown>();
  const tenants = new Map<string, { id: string; plan: Plan }>([
    [TENANT_ID, { id: TENANT_ID, plan: options?.plan ?? 'PRO' }],
  ]);
  const clients = new Map<
    string,
    {
      id: string;
      name: string;
      phone: string | null;
      trainerId: string;
      deletedAt: Date | null;
      status: string;
      paymentStatus: string;
    }
  >([
    [
      CLIENT_ID,
      {
        id: CLIENT_ID,
        name: 'Maria Oliveira',
        phone: options?.clientPhone === undefined ? '(11) 98765-4321' : options.clientPhone,
        trainerId: options?.clientTrainerId ?? TRAINER_USER_ID,
        deletedAt: null,
        status: 'ACTIVE',
        paymentStatus: 'CURRENT',
      },
    ],
  ]);
  const auditEntries: AuditEntryInput[] = [];

  const tenantClient = {
    tenant: {
      findUnique: vi.fn(async ({ where }: { where: { id: string } }) => {
        return tenants.get(where.id) ?? null;
      }),
    },
    client: {
      findFirst: vi.fn(async ({ where }: { where: { id: string; deletedAt: null } }) => {
        const found = clients.get(where.id);
        if (!found || found.deletedAt !== null) return null;
        return found;
      }),
      findMany: vi.fn(async () => {
        return Array.from(clients.values()).filter((c) => c.deletedAt === null);
      }),
    },
  };

  const prisma = {
    base: {
      platformConfig: {
        findUnique: vi.fn(async ({ where }: { where: { key: string } }) => {
          const val = platformConfigRows.get(where.key);
          return val !== undefined ? { key: where.key, value: val } : null;
        }),
        upsert: vi.fn(
          async ({
            where,
            create,
            update,
          }: {
            where: { key: string };
            create: { key: string; value: unknown };
            update: { value: unknown };
          }) => {
            const next = platformConfigRows.has(where.key) ? update.value : create.value;
            platformConfigRows.set(where.key, next);
            return { key: where.key, value: next };
          },
        ),
      },
      tenant: {
        findUnique: vi.fn(async ({ where }: { where: { id: string } }) => {
          return tenants.get(where.id) ?? null;
        }),
      },
    },
    forTenant: vi.fn(() => tenantClient),
  } as unknown as PrismaService;

  const audit = {
    record: vi.fn(async (entry: AuditEntryInput) => {
      auditEntries.push(entry);
      return { id: EVENT_ID };
    }),
  } as unknown as AuditService;

  const appConfig = {
    BOTCENTER_BASE_URL:
      options?.botcenterConfigured === false ? undefined : 'http://localhost:13000',
    BOTCENTER_API_KEY:
      options?.botcenterConfigured === false ? undefined : 'bc_live_test_secret123',
    BOTCENTER_WEBHOOK_SECRET: WEBHOOK_SECRET,
    BOTCENTER_BOT_SIGNING_SECRET: BOT_SECRET,
    publicApiUrl: 'http://localhost:3001',
  } as AppConfig;

  const botcenterClient = new BotCenterClientService(appConfig);
  const eligibilityPolicy = new ClientEligibilityPolicy();
  const whatsappService = new BotCenterWhatsappService(
    prisma,
    audit,
    botcenterClient,
    eligibilityPolicy,
  );

  const adminPrincipal: UserPrincipal = {
    kind: 'user',
    userId: ADMIN_USER_ID,
    tenantId: null,
    roleIds: ['role-admin'],
    roleKeys: ['PLATFORM_ADMIN'],
    permissions: new Set([
      'platform:config:manage',
      'platform:tenants:read',
      'platform:tenants:manage',
    ]),
    isPlatform: true,
  };

  const ownerPrincipal: UserPrincipal = {
    kind: 'user',
    userId: TRAINER_USER_ID,
    tenantId: TENANT_ID,
    roleIds: ['role-owner'],
    roleKeys: ['TENANT_OWNER'],
    permissions: new Set(['tenant:read', 'tenant:manage', 'client:read:tenant', 'client:write']),
    isPlatform: false,
  };

  const trainerPrincipal: UserPrincipal = {
    kind: 'user',
    userId: TRAINER_USER_ID,
    tenantId: TENANT_ID,
    roleIds: ['role-trainer'],
    roleKeys: ['TRAINER'],
    permissions: new Set(['tenant:read', 'client:read:own', 'client:write']),
    isPlatform: false,
  };

  return {
    prisma,
    audit,
    auditEntries,
    botcenterClient,
    whatsappService,
    adminPrincipal,
    ownerPrincipal,
    trainerPrincipal,
    tenants,
    clients,
  };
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
  it('processes message.received, message.status, conversation.transitioned (handoff), and instance.status events', async () => {
    const { whatsappService } = createWhatsappTestHarness();
    const service = createService({}, whatsappService);

    const events: BotCenterWebhookEvent[] = [
      {
        id: '01928f3e-0001-7c4d-9e5f-0123456789ab',
        type: 'message.received',
        created_at: '2026-11-01T22:00:00.000Z',
        data: {
          instance_id: INSTANCE_ID,
          external_ref: `tenant_${TENANT_ID}`,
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
          external_ref: `tenant_${TENANT_ID}`,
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
          external_ref: `tenant_${TENANT_ID}`,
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
          external_ref: `tenant_${TENANT_ID}`,
          status: 'connected',
          previous_status: 'connecting',
          phone_masked: '5511*****4321',
        },
      },
    ];

    for (const event of events) {
      const raw = Buffer.from(JSON.stringify(event), 'utf8');
      const signature = signBotCenterWebhook(WEBHOOK_SECRET, NOW_SECONDS, raw);
      const res = await service.handleWebhookEvent(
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
    expect(whatsappService.getCachedTenantState(TENANT_ID)).toMatchObject({
      instanceId: INSTANCE_ID,
      instanceStatus: 'connected',
      phoneMasked: '5511*****4321',
    });
  });

  it('deduplicates repeated deliveries with the same Webhook-Id', async () => {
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

    const first = await service.handleWebhookEvent(
      raw,
      { webhookId: EVENT_ID, timestamp: String(NOW_SECONDS), signature },
      event,
      NOW_MS,
    );
    const second = await service.handleWebhookEvent(
      raw,
      { webhookId: EVENT_ID, timestamp: String(NOW_SECONDS), signature },
      event,
      NOW_MS + 5000,
    );

    expect(first.deduplicated).toBe(false);
    expect(second.deduplicated).toBe(true);
    expect(service.getRecentEvents()).toHaveLength(1);
  });

  it('throws UnauthenticatedError (401) when the signature is invalid', async () => {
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

    await expect(
      service.handleWebhookEvent(
        raw,
        { webhookId: EVENT_ID, timestamp: String(NOW_SECONDS), signature: wrongSignature },
        event,
        NOW_MS,
      ),
    ).rejects.toThrow(UnauthenticatedError);
  });

  it('processes workout-request and schedule-evaluation bot callbacks signed with BOTCENTER_BOT_SIGNING_SECRET', async () => {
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

    const workoutRes = await controller.receiveWorkoutRequest(req, payload);
    expect(workoutRes).toEqual({
      received: true,
      action: 'workout-request',
      conversationId: CONVERSATION_ID,
      deduplicated: false,
    });

    const evalRes = await controller.receiveScheduleEvaluation(req, {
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

describe('BotCenterWhatsappService & Controllers (Paid Configurable Tenant Feature)', () => {
  it('manages platform-level WhatsApp config and per-tenant entitlement overrides with audit trail', async () => {
    const { whatsappService, adminPrincipal, ownerPrincipal, auditEntries } =
      createWhatsappTestHarness({ plan: 'START' });
    const adminController = new AdminWhatsappController(whatsappService);

    const initialConfig = await adminController.getConfig();
    expect(initialConfig).toEqual({
      whatsappByPlan: { FREE: false, START: false, PRO: true, STUDIO: true },
      whatsappPriceCents: 4990,
    });

    // START plan does not include WhatsApp by default
    const initialTenant = await adminController.getTenantWhatsapp(TENANT_ID);
    expect(initialTenant.plan).toBe('START');
    expect(initialTenant.planIncluded).toBe(false);
    expect(initialTenant.override).toBeNull();
    expect(initialTenant.enabled).toBe(false);

    // Override enabled=true for this START tenant
    const reqAdmin = { principal: adminPrincipal } as never;
    const overridden = await adminController.updateTenantWhatsapp(reqAdmin, TENANT_ID, {
      enabled: true,
      reason: 'Comprou o add-on WhatsApp BotCenter avulso',
    });
    expect(overridden.override).toBe(true);
    expect(overridden.enabled).toBe(true);

    // Tenant status reflects override=true
    const tenantStatus = await whatsappService.getTenantStatus(ownerPrincipal);
    expect(tenantStatus.enabled).toBe(true);
    expect(tenantStatus.override).toBe(true);
    expect(tenantStatus.planIncluded).toBe(false);
    expect(tenantStatus.priceCents).toBe(4990);

    // Reset override=null and enable START plan at platform level
    await adminController.updateTenantWhatsapp(reqAdmin, TENANT_ID, {
      enabled: null,
      reason: 'Voltar para regra padrão do plano',
    });
    const updatedPlatform = await adminController.updateConfig(reqAdmin, {
      whatsappByPlan: { FREE: false, START: true, PRO: true, STUDIO: true },
      whatsappPriceCents: 3990,
    });
    expect(updatedPlatform.whatsappByPlan.START).toBe(true);
    expect(updatedPlatform.whatsappPriceCents).toBe(3990);

    const statusAfterPlanUpdate = await whatsappService.getTenantStatus(ownerPrincipal);
    expect(statusAfterPlanUpdate.enabled).toBe(true);
    expect(statusAfterPlanUpdate.planIncluded).toBe(true);
    expect(statusAfterPlanUpdate.override).toBeNull();

    expect(auditEntries.map((a) => a.action)).toEqual([
      'admin.tenant.whatsapp',
      'admin.tenant.whatsapp',
      'admin.whatsapp.config.change',
    ]);
  });

  it('enforces 403 WHATSAPP_FEATURE_DISABLED on FREE/START without override and on PRO when admin sets override: false', async () => {
    for (const plan of ['FREE', 'START'] as const) {
      const { whatsappService, ownerPrincipal } = createWhatsappTestHarness({ plan });

      await expect(
        whatsappService.connectInstance(ownerPrincipal, { method: 'qrcode' }),
      ).rejects.toThrowError(ForbiddenError);

      await expect(
        whatsappService.connectInstance(ownerPrincipal, { method: 'qrcode' }),
      ).rejects.toMatchObject({
        code: 'WHATSAPP_FEATURE_DISABLED',
        status: 403,
      });

      await expect(whatsappService.publishBot(ownerPrincipal)).rejects.toMatchObject({
        code: 'WHATSAPP_FEATURE_DISABLED',
        status: 403,
      });

      await expect(
        whatsappService.sendClientMessage(ownerPrincipal, CLIENT_ID, {
          kind: 'WORKOUT_REMINDER',
        }),
      ).rejects.toMatchObject({
        code: 'WHATSAPP_FEATURE_DISABLED',
        status: 403,
      });
    }

    // Admin explicitly disables WhatsApp (override: false) on a PRO tenant
    const {
      whatsappService: proWhatsapp,
      adminPrincipal,
      ownerPrincipal: proOwner,
    } = createWhatsappTestHarness({ plan: 'PRO' });

    await proWhatsapp.updateAdminTenantWhatsapp(adminPrincipal, TENANT_ID, {
      enabled: false,
      reason: 'Suspensão administrativa do add-on WhatsApp',
    });

    const proStatus = await proWhatsapp.getTenantStatus(proOwner);
    expect(proStatus.plan).toBe('PRO');
    expect(proStatus.planIncluded).toBe(true);
    expect(proStatus.override).toBe(false);
    expect(proStatus.enabled).toBe(false);

    await expect(proWhatsapp.connectInstance(proOwner, { method: 'qrcode' })).rejects.toMatchObject(
      {
        code: 'WHATSAPP_FEATURE_DISABLED',
        status: 403,
      },
    );

    await expect(proWhatsapp.publishBot(proOwner)).rejects.toMatchObject({
      code: 'WHATSAPP_FEATURE_DISABLED',
      status: 403,
    });

    await expect(
      proWhatsapp.sendClientMessage(proOwner, CLIENT_ID, {
        kind: 'WORKOUT_REMINDER',
      }),
    ).rejects.toMatchObject({
      code: 'WHATSAPP_FEATURE_DISABLED',
      status: 403,
    });
  });

  it('enforces 409 WHATSAPP_INSTANCE_NOT_READY before instance is connected and 503 WHATSAPP_UNAVAILABLE when unconfigured or upstream fails', async () => {
    const { whatsappService, ownerPrincipal } = createWhatsappTestHarness({
      plan: 'PRO',
      botcenterConfigured: false,
    });

    await expect(
      whatsappService.connectInstance(ownerPrincipal, { method: 'qrcode' }),
    ).rejects.toMatchObject({
      code: 'WHATSAPP_UNAVAILABLE',
      status: 503,
    });

    await expect(whatsappService.publishBot(ownerPrincipal)).rejects.toThrowError(ConflictError);
    await expect(whatsappService.publishBot(ownerPrincipal)).rejects.toMatchObject({
      code: 'WHATSAPP_INSTANCE_NOT_READY',
      status: 409,
    });

    await expect(
      whatsappService.sendClientMessage(ownerPrincipal, CLIENT_ID, {
        kind: 'WORKOUT_REMINDER',
      }),
    ).rejects.toMatchObject({
      code: 'WHATSAPP_INSTANCE_NOT_READY',
      status: 409,
    });

    // Upstream HTTP failure and network error both produce 503 WHATSAPP_UNAVAILABLE
    const { botcenterClient } = createWhatsappTestHarness({ plan: 'PRO' });
    const fetchSpy = vi
      .spyOn(globalThis, 'fetch')
      .mockResolvedValueOnce(new Response('Bad Gateway', { status: 502 }))
      .mockRejectedValueOnce(new Error('connect ECONNREFUSED 127.0.0.1:13000'));

    await expect(botcenterClient.ensureInstance(`tenant_${TENANT_ID}`)).rejects.toMatchObject({
      code: 'WHATSAPP_UNAVAILABLE',
      status: 503,
    });

    await expect(
      botcenterClient.sendTextMessage({
        instanceId: INSTANCE_ID,
        to: '5511987654321',
        text: 'Teste',
      }),
    ).rejects.toMatchObject({
      code: 'WHATSAPP_UNAVAILABLE',
      status: 503,
    });

    fetchSpy.mockRestore();
  });

  it('reuses existing active instance from BotCenter without calling POST /v1/instances', async () => {
    const { botcenterClient } = createWhatsappTestHarness({ plan: 'PRO' });
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          data: [
            {
              id: INSTANCE_ID,
              external_ref: `tenant_${TENANT_ID}`,
              status: 'connecting',
              phone_masked: '5511*****4321',
            },
          ],
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      ),
    );

    const instance = await botcenterClient.ensureInstance(`tenant_${TENANT_ID}`);
    expect(instance.instanceId).toBe(INSTANCE_ID);
    expect(instance.status).toBe('connecting');
    expect(instance.phoneMasked).toBe('5511*****4321');
    expect(fetchSpy).toHaveBeenCalledTimes(1);
    expect(fetchSpy).toHaveBeenCalledWith(
      expect.stringContaining('/v1/instances?external_ref='),
      expect.objectContaining({ method: 'GET' }),
    );

    fetchSpy.mockRestore();
  });

  it('connects instance (qrcode & pairing_code), publishes PersonalLife bot, and sends outbound client messages (WORKOUT_REMINDER, MAGIC_LINK, EVALUATION_REMINDER, CUSTOM) via BotCenter', async () => {
    const { whatsappService, botcenterClient, ownerPrincipal, trainerPrincipal, auditEntries } =
      createWhatsappTestHarness({ plan: 'PRO' });
    const controller = new BotCenterWhatsappController(whatsappService);

    vi.spyOn(botcenterClient, 'ensureInstance').mockResolvedValue({
      instanceId: INSTANCE_ID,
      status: 'created',
      phoneMasked: '5511*****4321',
    });
    vi.spyOn(botcenterClient, 'connectInstance').mockImplementation(async (_id, input) => ({
      status: 'connecting',
      eventsUrl: `http://localhost:13000/v1/instances/${INSTANCE_ID}/events`,
      pairingCode: input.method === 'pairing_code' ? '1234-5678' : null,
    }));
    vi.spyOn(botcenterClient, 'publishPersonalLifeBot').mockResolvedValue({
      botId: 'personallife-assistant',
      signingSecret: BOT_SECRET,
    });
    const sendSpy = vi.spyOn(botcenterClient, 'sendTextMessage').mockResolvedValue({
      messageId: EVENT_ID,
      status: 'queued',
    });

    const reqOwner = {
      principal: ownerPrincipal,
      header: () => 'idem-key-12345678',
    } as never;

    const connectedQr = await controller.connectInstance(reqOwner, {
      method: 'qrcode',
    });
    expect(connectedQr).toEqual({
      instanceId: INSTANCE_ID,
      status: 'connecting',
      eventsUrl: `http://localhost:13000/v1/instances/${INSTANCE_ID}/events`,
      pairingCode: null,
    });

    const connected = await controller.connectInstance(reqOwner, {
      method: 'pairing_code',
      phone: '5511987654321',
    });
    expect(connected).toEqual({
      instanceId: INSTANCE_ID,
      status: 'connecting',
      eventsUrl: `http://localhost:13000/v1/instances/${INSTANCE_ID}/events`,
      pairingCode: '1234-5678',
    });

    const published = await controller.publishBot(reqOwner);
    expect(published).toEqual({
      botId: tenantBotId(TENANT_ID),
      instanceId: INSTANCE_ID,
      published: true,
    });

    const sentWorkout = await controller.sendClientMessage(reqOwner, CLIENT_ID, {
      kind: 'WORKOUT_REMINDER',
    });
    expect(sentWorkout).toEqual({
      messageId: EVENT_ID,
      status: 'queued',
      to: '5511987654321',
      clientId: CLIENT_ID,
      kind: 'WORKOUT_REMINDER',
      text: 'Olá, Maria! Seu treino atualizado já está disponível no PersonalLife 💪',
    });

    const sentMsg = await controller.sendClientMessage(reqOwner, CLIENT_ID, {
      kind: 'MAGIC_LINK',
      url: 'https://app.personallife.com.br/l/tok123',
    });
    expect(sentMsg).toEqual({
      messageId: EVENT_ID,
      status: 'queued',
      to: '5511987654321',
      clientId: CLIENT_ID,
      kind: 'MAGIC_LINK',
      text: 'Olá, Maria! Acesse seu portal de treinos no PersonalLife: https://app.personallife.com.br/l/tok123',
    });
    expect(sendSpy).toHaveBeenCalledWith({
      instanceId: INSTANCE_ID,
      to: '5511987654321',
      text: 'Olá, Maria! Acesse seu portal de treinos no PersonalLife: https://app.personallife.com.br/l/tok123',
      idempotencyKey: 'idem-key-12345678',
    });

    const sentEval = await controller.sendClientMessage(reqOwner, CLIENT_ID, {
      kind: 'EVALUATION_REMINDER',
    });
    expect(sentEval).toEqual({
      messageId: EVENT_ID,
      status: 'queued',
      to: '5511987654321',
      clientId: CLIENT_ID,
      kind: 'EVALUATION_REMINDER',
      text: 'Olá, Maria! Passando para lembrar da sua avaliação física no PersonalLife 📋',
    });

    const sentCustom = await controller.sendClientMessage(reqOwner, CLIENT_ID, {
      kind: 'CUSTOM',
      text: 'Parabéns pela evolução na semana!',
    });
    expect(sentCustom).toEqual({
      messageId: EVENT_ID,
      status: 'queued',
      to: '5511987654321',
      clientId: CLIENT_ID,
      kind: 'CUSTOM',
      text: 'Parabéns pela evolução na semana!',
    });

    // Trainer who does not own the client and lacks client:read:tenant gets 404 NOT_FOUND
    const otherTrainer: UserPrincipal = {
      ...trainerPrincipal,
      userId: '01928f3e-8888-7c4d-9e5f-0123456789ab',
    };
    await expect(
      whatsappService.sendClientMessage(otherTrainer, CLIENT_ID, {
        kind: 'WORKOUT_REMINDER',
      }),
    ).rejects.toThrowError(NotFoundError);

    // CUSTOM message without text throws ValidationError (400)
    await expect(
      whatsappService.sendClientMessage(ownerPrincipal, CLIENT_ID, {
        kind: 'CUSTOM',
      }),
    ).rejects.toThrowError(ValidationError);

    expect(auditEntries.map((a) => a.action)).toEqual([
      'whatsapp.instance.connect',
      'whatsapp.instance.connect',
      'whatsapp.bot.publish',
      'whatsapp.message.send',
      'whatsapp.message.send',
      'whatsapp.message.send',
      'whatsapp.message.send',
    ]);
  });

  it('normalizes Brazilian phone numbers and rejects missing or invalid E.164 numbers with 422 WHATSAPP_CLIENT_PHONE_INVALID unless overridden', async () => {
    expect(normalizeBrazilPhone('(11) 98765-4321')).toBe('5511987654321');
    expect(normalizeBrazilPhone('+55 21 99888-7766')).toBe('5521998887766');
    expect(normalizeBrazilPhone(null)).toBeNull();

    const botDef = buildPersonalLifeBotDefinition('http://localhost:3001/', INSTANCE_ID);
    expect(botDef.id).toBe('personallife-assistant');
    expect(botDef.instance_ids).toEqual([INSTANCE_ID]);
    expect(resolveWhatsappMessageText('EVALUATION_REMINDER', 'João Silva')).toContain('João');

    for (const invalidClientPhone of ['123', null] as const) {
      const { whatsappService, botcenterClient, ownerPrincipal } = createWhatsappTestHarness({
        plan: 'PRO',
        clientPhone: invalidClientPhone,
      });
      vi.spyOn(botcenterClient, 'ensureInstance').mockResolvedValue({
        instanceId: INSTANCE_ID,
        status: 'connected',
        phoneMasked: '5511*****4321',
      });
      vi.spyOn(botcenterClient, 'connectInstance').mockResolvedValue({
        status: 'connected',
        eventsUrl: null,
        pairingCode: null,
      });
      vi.spyOn(botcenterClient, 'sendTextMessage').mockResolvedValue({
        messageId: EVENT_ID,
        status: 'queued',
      });
      await whatsappService.connectInstance(ownerPrincipal, { method: 'qrcode' });

      await expect(
        whatsappService.sendClientMessage(ownerPrincipal, CLIENT_ID, {
          kind: 'WORKOUT_REMINDER',
        }),
      ).rejects.toThrowError(DomainError);

      await expect(
        whatsappService.sendClientMessage(ownerPrincipal, CLIENT_ID, {
          kind: 'WORKOUT_REMINDER',
        }),
      ).rejects.toMatchObject({
        code: 'WHATSAPP_CLIENT_PHONE_INVALID',
        status: 422,
      });

      // Valid phone override succeeds even when stored client phone is missing/invalid
      const withOverride = await whatsappService.sendClientMessage(ownerPrincipal, CLIENT_ID, {
        kind: 'WORKOUT_REMINDER',
        phone: '5511999998888',
      });
      expect(withOverride.to).toBe('5511999998888');
    }
  });

  describe('Bot State Machine Toggle and Portfolio Recipient Eligibility Policy', () => {
    it('activates and deactivates bot with PUT /v1/whatsapp/bot, recording audit trails', async () => {
      const { whatsappService, ownerPrincipal, botcenterClient, auditEntries } =
        createWhatsappTestHarness();
      const controller = new BotCenterWhatsappController(whatsappService);
      const reqOwner = { principal: ownerPrincipal } as never;
      vi.spyOn(botcenterClient, 'ensureInstance').mockResolvedValue({
        instanceId: INSTANCE_ID,
        status: 'connecting',
        phoneMasked: null,
      });
      vi.spyOn(botcenterClient, 'connectInstance').mockResolvedValue({
        status: 'connecting',
        eventsUrl: 'http://localhost:13000/events',
        pairingCode: null,
      });
      const publishSpy = vi
        .spyOn(botcenterClient, 'publishPersonalLifeBot')
        .mockResolvedValue({ botId: tenantBotId(TENANT_ID), signingSecret: BOT_SECRET });

      await controller.connectInstance(reqOwner, { method: 'qrcode' });

      // Enable bot
      const enabledRes = await controller.setBot(reqOwner, { enabled: true });
      expect(enabledRes).toEqual({
        botId: tenantBotId(TENANT_ID),
        instanceId: INSTANCE_ID,
        enabled: true,
      });
      expect(publishSpy).toHaveBeenLastCalledWith(INSTANCE_ID, {
        botId: tenantBotId(TENANT_ID),
        enabled: true,
      });
      const statusAfterEnable = await whatsappService.getTenantStatus(ownerPrincipal);
      expect(statusAfterEnable.botPublished).toBe(true);

      // Disable bot
      const disabledRes = await controller.setBot(reqOwner, { enabled: false });
      expect(disabledRes).toEqual({
        botId: tenantBotId(TENANT_ID),
        instanceId: INSTANCE_ID,
        enabled: false,
      });
      expect(publishSpy).toHaveBeenLastCalledWith(INSTANCE_ID, {
        botId: tenantBotId(TENANT_ID),
        enabled: false,
      });
      const statusAfterDisable = await whatsappService.getTenantStatus(ownerPrincipal);
      expect(statusAfterDisable.botPublished).toBe(false);

      expect(auditEntries.map((a) => a.action)).toContain('whatsapp.bot.enable');
      expect(auditEntries.map((a) => a.action)).toContain('whatsapp.bot.disable');
    });

    it('blocks tenant sends for INACTIVE or OVERDUE clients with 422 WHATSAPP_RECIPIENT_BLOCKED', async () => {
      const { whatsappService, ownerPrincipal, botcenterClient, clients, auditEntries } =
        createWhatsappTestHarness();
      const controller = new BotCenterWhatsappController(whatsappService);
      const reqOwner = { principal: ownerPrincipal } as never;
      vi.spyOn(botcenterClient, 'ensureInstance').mockResolvedValue({
        instanceId: INSTANCE_ID,
        status: 'connected',
        phoneMasked: '5511*****4321',
      });
      vi.spyOn(botcenterClient, 'connectInstance').mockResolvedValue({
        status: 'connected',
        eventsUrl: 'http://localhost:13000/events',
        pairingCode: null,
      });
      await controller.connectInstance(reqOwner, { method: 'qrcode' });

      // Simulate client INACTIVE
      clients.set(CLIENT_ID, {
        ...clients.get(CLIENT_ID)!,
        name: 'Maria Inativa',
        status: 'INACTIVE',
        paymentStatus: 'CURRENT',
      });

      await expect(
        whatsappService.sendClientMessage(ownerPrincipal, CLIENT_ID, {
          kind: 'WORKOUT_REMINDER',
        }),
      ).rejects.toMatchObject({
        code: 'WHATSAPP_RECIPIENT_BLOCKED',
        status: 422,
        extensions: { reason: 'CLIENT_INACTIVE' },
      });

      // Simulate client OVERDUE
      clients.set(CLIENT_ID, {
        ...clients.get(CLIENT_ID)!,
        name: 'Maria Inadimplente',
        status: 'ACTIVE',
        paymentStatus: 'OVERDUE',
      });

      await expect(
        whatsappService.sendClientMessage(ownerPrincipal, CLIENT_ID, {
          kind: 'WORKOUT_REMINDER',
        }),
      ).rejects.toMatchObject({
        code: 'WHATSAPP_RECIPIENT_BLOCKED',
        status: 422,
        extensions: { reason: 'CLIENT_OVERDUE' },
      });

      expect(auditEntries.filter((a) => a.action === 'whatsapp.message.blocked')).toHaveLength(2);
    });

    it('evaluates contact eligibility via POST /v1/webhooks/botcenter/eligibility', async () => {
      const { whatsappService, ownerPrincipal, botcenterClient, clients } =
        createWhatsappTestHarness();
      const webhooksService = createService({}, whatsappService);
      const webhooksController = new BotCenterWebhooksController(webhooksService);

      vi.spyOn(botcenterClient, 'ensureInstance').mockResolvedValue({
        instanceId: INSTANCE_ID,
        status: 'connected',
        phoneMasked: '5511*****4321',
      });
      vi.spyOn(botcenterClient, 'connectInstance').mockResolvedValue({
        status: 'connected',
        eventsUrl: 'http://localhost:13000/events',
        pairingCode: null,
      });
      vi.spyOn(botcenterClient, 'publishPersonalLifeBot').mockResolvedValue({
        botId: tenantBotId(TENANT_ID),
        signingSecret: BOT_SECRET,
      });
      await whatsappService.connectInstance(ownerPrincipal, { method: 'qrcode' });

      // While bot is not enabled, eligibility fails closed with BOT_DISABLED
      const nowSec = Math.floor(Date.now() / 1000);
      const reqPayload = {
        conversation_id: CONVERSATION_ID,
        instance_id: INSTANCE_ID,
        external_ref: `tenant_${TENANT_ID}`,
        contact: '5511987654321',
      };
      const rawBuf = Buffer.from(JSON.stringify(reqPayload), 'utf8');
      const sig = signBotCenterWebhook(BOT_SECRET, nowSec, rawBuf);
      const req = {
        rawBody: rawBuf,
        header: (name: string) => {
          if (name === 'Webhook-Id') return '01928f3e-cccc-7c4d-9e5f-0123456789ab';
          if (name === 'Webhook-Timestamp') return String(nowSec);
          if (name === 'Webhook-Signature') return sig;
          return undefined;
        },
      } as unknown as RequestWithRawBody & Request;

      const disabledRes = await webhooksController.receiveEligibility(req, reqPayload);
      expect(disabledRes).toEqual({ eligible: false, reason: 'BOT_DISABLED' });

      // Enable bot
      await whatsappService.setBotEnabled(ownerPrincipal, true);

      // Number in portfolio and active & current -> eligible: true
      const eligibleRes = await webhooksController.receiveEligibility(req, reqPayload);
      expect(eligibleRes).toEqual({ eligible: true, reason: null });

      // Number not in portfolio -> eligible: false, reason: NOT_IN_PORTFOLIO
      const unknownPayload = { ...reqPayload, contact: '5511999990000' };
      const unknownBuf = Buffer.from(JSON.stringify(unknownPayload), 'utf8');
      const unknownSig = signBotCenterWebhook(BOT_SECRET, nowSec, unknownBuf);
      const unknownReq = {
        rawBody: unknownBuf,
        header: (name: string) => {
          if (name === 'Webhook-Id') return '01928f3e-dddd-7c4d-9e5f-0123456789ab';
          if (name === 'Webhook-Timestamp') return String(nowSec);
          if (name === 'Webhook-Signature') return unknownSig;
          return undefined;
        },
      } as unknown as RequestWithRawBody & Request;

      const notInPortfolioRes = await webhooksController.receiveEligibility(
        unknownReq,
        unknownPayload,
      );
      expect(notInPortfolioRes).toEqual({ eligible: false, reason: 'NOT_IN_PORTFOLIO' });

      // Contact is OVERDUE -> ignored on bot callbacks
      clients.set(CLIENT_ID, {
        ...clients.get(CLIENT_ID)!,
        name: 'Maria Oliveira',
        phone: '11987654321',
        status: 'ACTIVE',
        paymentStatus: 'OVERDUE',
      });
      const overdueCallbackPayload = {
        conversation_id: '01928f3e-9999-7c4d-9e5f-111122223333',
        instance_id: INSTANCE_ID,
        external_ref: `tenant_${TENANT_ID}`,
        contact: '5511987654321',
        bot_id: tenantBotId(TENANT_ID),
        bot_version: 1,
        state: 'consultar_treino',
        variables: {},
      };
      const overdueBuf = Buffer.from(JSON.stringify(overdueCallbackPayload), 'utf8');
      const overdueSig = signBotCenterWebhook(BOT_SECRET, nowSec, overdueBuf);
      const overdueReq = {
        rawBody: overdueBuf,
        header: (name: string) => {
          if (name === 'Webhook-Id') return '01928f3e-eeee-7c4d-9e5f-0123456789ab';
          if (name === 'Webhook-Timestamp') return String(nowSec);
          if (name === 'Webhook-Signature') return overdueSig;
          return undefined;
        },
      } as unknown as RequestWithRawBody & Request;

      const overdueCallbackRes = await webhooksController.receiveWorkoutRequest(
        overdueReq,
        overdueCallbackPayload,
      );
      expect(overdueCallbackRes).toEqual({
        received: true,
        action: 'workout-request',
        conversationId: '01928f3e-9999-7c4d-9e5f-111122223333',
        deduplicated: false,
        ignored: 'CLIENT_OVERDUE',
      });
    });
  });
});
