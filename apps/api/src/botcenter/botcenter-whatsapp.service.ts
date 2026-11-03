import { Injectable } from '@nestjs/common';
import { hasPermission } from '@personallife/authz';
import {
  BOTCENTER_INSTANCE_STATUSES,
  BotCenterPhoneNumber,
  ClientPaymentStatus,
  ClientStatus,
  DEFAULT_WHATSAPP_BY_PLAN,
  WhatsappPlatformConfig,
} from '@personallife/contracts';
import type {
  AdminTenantWhatsappConfig,
  BotCenterEligibilityResponse,
  BotCenterInstanceStatus,
  ConnectWhatsappInstanceRequest,
  ConnectWhatsappInstanceResponse,
  PublishWhatsappBotResponse,
  SendClientWhatsappMessageRequest,
  SendClientWhatsappMessageResponse,
  SetWhatsappBotResponse,
  TenantWhatsappStatus,
  UpdateTenantWhatsappRequest,
  UpdateWhatsappPlatformConfigRequest,
  WhatsappMessageKind,
  WhatsappPlatformConfig as WhatsappPlatformConfigType,
} from '@personallife/contracts';
import { AuditService } from '../audit/audit.service';
import { tenantOf } from '../authz/principal';
import type { UserPrincipal } from '../authz/principal';
import {
  ConflictError,
  DomainError,
  ForbiddenError,
  NotFoundError,
  ValidationError,
} from '../common/errors/domain-error';
import { maskPhone, normalizeBrazilPhone } from './botcenter-phone';
import { ClientEligibilityPolicy, PortfolioClient } from './client-eligibility.policy';
import { PrismaService } from '../tenancy/prisma.service';
import { getLogger } from '../telemetry/logger';
import {
  BotCenterClientService,
  DEFAULT_BOTCENTER_RATE_LIMIT_PER_MINUTE,
} from './botcenter-client.service';

export { maskPhone, normalizeBrazilPhone } from './botcenter-phone';

export const WHATSAPP_PLATFORM_CONFIG_KEY = 'whatsapp:config';
export const DEFAULT_WHATSAPP_PRICE_CENTS = 4990;

const EXTERNAL_REF_TENANT_REGEX =
  /^(?:tenant|trainer)_([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})$/i;

export function tenantWhatsappConfigKey(tenantId: string): string {
  return `whatsapp:tenant:${tenantId}`;
}

export function tenantExternalRef(tenantId: string): string {
  return `tenant_${tenantId}`;
}

export function tenantBotId(tenantId: string): string {
  return `personallife-assistant-${tenantId.toLowerCase()}`;
}

export function defaultWhatsappPlatformConfig(): WhatsappPlatformConfigType {
  return {
    whatsappByPlan: { ...DEFAULT_WHATSAPP_BY_PLAN },
    whatsappPriceCents: DEFAULT_WHATSAPP_PRICE_CENTS,
  };
}

export type StoredTenantWhatsappState = {
  override: boolean | null;
  instanceId: string | null;
  instanceStatus: BotCenterInstanceStatus | null;
  phoneMasked: string | null;
  botPublished: boolean;
  updatedAt: string | null;
};

function defaultTenantWhatsappState(): StoredTenantWhatsappState {
  return {
    override: null,
    instanceId: null,
    instanceStatus: null,
    phoneMasked: null,
    botPublished: false,
    updatedAt: null,
  };
}

function parseStoredTenantWhatsappState(raw: unknown): StoredTenantWhatsappState {
  const defaults = defaultTenantWhatsappState();
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return defaults;
  }
  const obj = raw as Record<string, unknown>;
  const override = typeof obj['override'] === 'boolean' ? obj['override'] : null;
  const instanceId = typeof obj['instanceId'] === 'string' ? obj['instanceId'] : null;
  const instanceStatus =
    typeof obj['instanceStatus'] === 'string' &&
    (BOTCENTER_INSTANCE_STATUSES as readonly string[]).includes(obj['instanceStatus'])
      ? (obj['instanceStatus'] as BotCenterInstanceStatus)
      : null;
  const phoneMasked = typeof obj['phoneMasked'] === 'string' ? obj['phoneMasked'] : null;
  const botPublished = typeof obj['botPublished'] === 'boolean' ? obj['botPublished'] : false;
  const updatedAt = typeof obj['updatedAt'] === 'string' ? obj['updatedAt'] : null;

  return {
    override,
    instanceId,
    instanceStatus,
    phoneMasked,
    botPublished,
    updatedAt,
  };
}

export function resolveWhatsappMessageText(
  kind: WhatsappMessageKind,
  clientName: string,
  text?: string,
  url?: string,
): string {
  const firstName = clientName.trim().split(/\s+/)[0] || clientName;
  switch (kind) {
    case 'WORKOUT_REMINDER':
      return (
        text ?? `Olá, ${firstName}! Seu treino atualizado já está disponível no PersonalLife 💪`
      );
    case 'MAGIC_LINK':
      return (
        text ??
        `Olá, ${firstName}! Acesse seu portal de treinos no PersonalLife${url ? `: ${url}` : '.'}`
      );
    case 'EVALUATION_REMINDER':
      return (
        text ??
        `Olá, ${firstName}! Passando para lembrar da sua avaliação física no PersonalLife 📋`
      );
    case 'CUSTOM':
      if (!text) {
        throw new ValidationError('Message text is required for CUSTOM messages', [
          { path: 'text', message: 'Required' },
        ]);
      }
      return text;
  }
}

@Injectable()
export class BotCenterWhatsappService {
  private readonly logger = getLogger('botcenter-whatsapp');
  private readonly stateCache = new Map<string, StoredTenantWhatsappState>();

  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly botcenter: BotCenterClientService,
    private readonly eligibilityPolicy: ClientEligibilityPolicy,
  ) {}

  async getPlatformConfig(): Promise<WhatsappPlatformConfigType> {
    const row = await this.prisma.base.platformConfig.findUnique({
      where: { key: WHATSAPP_PLATFORM_CONFIG_KEY },
    });
    if (!row?.value) {
      return defaultWhatsappPlatformConfig();
    }
    const parsed = WhatsappPlatformConfig.safeParse(row.value);
    if (!parsed.success) {
      this.logger.warn(
        { issues: parsed.error.issues.map((i) => i.path.join('.')) },
        'invalid whatsapp:config row in platform_config; falling back to defaults',
      );
      return defaultWhatsappPlatformConfig();
    }
    return parsed.data;
  }

  async updatePlatformConfig(
    admin: UserPrincipal,
    input: UpdateWhatsappPlatformConfigRequest,
  ): Promise<WhatsappPlatformConfigType> {
    const previous = await this.getPlatformConfig();
    const next: WhatsappPlatformConfigType = {
      whatsappByPlan: { ...input.whatsappByPlan },
      whatsappPriceCents:
        input.whatsappPriceCents === undefined
          ? previous.whatsappPriceCents
          : input.whatsappPriceCents,
    };

    await this.prisma.base.platformConfig.upsert({
      where: { key: WHATSAPP_PLATFORM_CONFIG_KEY },
      create: { key: WHATSAPP_PLATFORM_CONFIG_KEY, value: next },
      update: { value: next },
    });

    await this.audit.record({
      tenantId: null,
      actorType: 'USER',
      actorId: admin.userId,
      action: 'admin.whatsapp.config.change',
      targetId: WHATSAPP_PLATFORM_CONFIG_KEY,
      reason: `${JSON.stringify(previous)} -> ${JSON.stringify(next)}`,
    });

    this.logger.info(
      { whatsappByPlan: next.whatsappByPlan, whatsappPriceCents: next.whatsappPriceCents },
      'platform whatsapp config updated',
    );
    return next;
  }

  async getAdminTenantWhatsapp(tenantId: string): Promise<AdminTenantWhatsappConfig> {
    const tenant = await this.prisma.base.tenant.findUnique({
      where: { id: tenantId },
      select: { id: true, plan: true },
    });
    if (!tenant) {
      throw new NotFoundError('Tenant not found');
    }

    const [platformConfig, state] = await Promise.all([
      this.getPlatformConfig(),
      this.readTenantState(tenantId),
    ]);

    const planIncluded = platformConfig.whatsappByPlan[tenant.plan];
    const enabled = state.override !== null ? state.override : planIncluded;

    return {
      tenantId: tenant.id,
      plan: tenant.plan,
      planIncluded,
      override: state.override,
      enabled,
      instanceId: state.instanceId,
      externalRef: tenantExternalRef(tenant.id),
      instanceStatus: state.instanceStatus,
      phoneMasked: state.phoneMasked,
      botPublished: state.botPublished,
      updatedAt: state.updatedAt,
    };
  }

  async updateAdminTenantWhatsapp(
    admin: UserPrincipal,
    tenantId: string,
    input: UpdateTenantWhatsappRequest,
  ): Promise<AdminTenantWhatsappConfig> {
    const tenant = await this.prisma.base.tenant.findUnique({
      where: { id: tenantId },
      select: { id: true, plan: true },
    });
    if (!tenant) {
      throw new NotFoundError('Tenant not found');
    }

    await this.writeTenantState(tenantId, { override: input.enabled });

    await this.audit.record({
      tenantId: tenant.id,
      actorType: 'USER',
      actorId: admin.userId,
      action: 'admin.tenant.whatsapp',
      targetId: tenant.id,
      reason: input.reason,
    });

    this.logger.info(
      { tenantId: tenant.id, override: input.enabled, actorId: admin.userId },
      'admin updated tenant whatsapp entitlement override',
    );

    return this.getAdminTenantWhatsapp(tenant.id);
  }

  async getTenantStatus(user: UserPrincipal): Promise<TenantWhatsappStatus> {
    const tenantId = tenantOf(user);
    const tenant = await this.findTenantById(tenantId);
    if (!tenant) {
      throw new NotFoundError('Tenant not found');
    }

    const [platformConfig, state] = await Promise.all([
      this.getPlatformConfig(),
      this.readTenantState(tenantId),
    ]);

    const planIncluded = platformConfig.whatsappByPlan[tenant.plan];
    const enabled = state.override !== null ? state.override : planIncluded;

    return {
      enabled,
      plan: tenant.plan,
      planIncluded,
      override: state.override,
      priceCents: platformConfig.whatsappPriceCents,
      botcenterConfigured: this.botcenter.isConfigured(),
      instanceId: state.instanceId,
      externalRef: tenantExternalRef(tenant.id),
      instanceStatus: state.instanceStatus,
      phoneMasked: state.phoneMasked,
      botPublished: state.botPublished,
      rateLimitPerMinute: DEFAULT_BOTCENTER_RATE_LIMIT_PER_MINUTE,
    };
  }

  async connectInstance(
    user: UserPrincipal,
    input: ConnectWhatsappInstanceRequest,
  ): Promise<ConnectWhatsappInstanceResponse> {
    const tenantId = tenantOf(user);
    const status = await this.getTenantStatus(user);
    this.assertAddOnEnabled(status);

    const method = input.method ?? 'qrcode';
    const ensured = await this.botcenter.ensureInstance(status.externalRef);
    const connected = await this.botcenter.connectInstance(ensured.instanceId, {
      method,
      phone: input.phone,
    });

    await this.writeTenantState(tenantId, {
      instanceId: ensured.instanceId,
      instanceStatus: connected.status,
      phoneMasked: ensured.phoneMasked ?? status.phoneMasked,
    });

    await this.audit.record({
      tenantId,
      actorType: 'USER',
      actorId: user.userId,
      action: 'whatsapp.instance.connect',
      targetId: ensured.instanceId,
      reason: method,
    });

    return {
      instanceId: ensured.instanceId,
      status: connected.status,
      eventsUrl: connected.eventsUrl,
      pairingCode: connected.pairingCode,
    };
  }

  async publishBot(user: UserPrincipal): Promise<PublishWhatsappBotResponse> {
    const result = await this.setBotEnabled(user, true, 'whatsapp.bot.publish');
    return {
      botId: result.botId,
      instanceId: result.instanceId,
      published: true,
    };
  }

  async setBotEnabled(
    user: UserPrincipal,
    enabled: boolean,
    auditAction: 'whatsapp.bot.enable' | 'whatsapp.bot.disable' | 'whatsapp.bot.publish' = enabled
      ? 'whatsapp.bot.enable'
      : 'whatsapp.bot.disable',
  ): Promise<SetWhatsappBotResponse> {
    const tenantId = tenantOf(user);
    const status = await this.getTenantStatus(user);
    this.assertAddOnEnabled(status);
    const instanceId = this.assertInstanceReady(status);

    const botId = tenantBotId(tenantId);
    await this.botcenter.publishPersonalLifeBot(instanceId, { botId, enabled });

    await this.writeTenantState(tenantId, {
      botPublished: enabled,
    });

    await this.audit.record({
      tenantId,
      actorType: 'USER',
      actorId: user.userId,
      action: auditAction,
      targetId: instanceId,
      reason: botId,
    });

    return {
      botId,
      instanceId,
      enabled,
    };
  }

  async sendClientMessage(
    user: UserPrincipal,
    clientId: string,
    input: SendClientWhatsappMessageRequest,
    idempotencyKey?: string,
  ): Promise<SendClientWhatsappMessageResponse> {
    const tenantId = tenantOf(user);
    const status = await this.getTenantStatus(user);
    this.assertAddOnEnabled(status);
    const instanceId = this.assertInstanceReady(status);
    this.assertBotcenterConfigured();

    const client = await this.loadVisibleClient(user, tenantId, clientId);
    const to = this.resolveRecipientPhone(client.phone, input.phone);

    const portfolioClients = await this.findPortfolioClientsByPhone(tenantId, to);
    const checkedClientsMap = new Map<string, PortfolioClient>();
    for (const c of portfolioClients) {
      checkedClientsMap.set(c.id, c);
    }
    checkedClientsMap.set(client.id, {
      id: client.id,
      status: client.status,
      paymentStatus: client.paymentStatus,
    });
    const decision = this.eligibilityPolicy.evaluate(Array.from(checkedClientsMap.values()));
    if (!decision.eligible) {
      this.logger.warn(
        {
          tenantId,
          clientId: client.id,
          to: maskPhone(to),
          reason: decision.reason,
        },
        'whatsapp client message send blocked by recipient eligibility policy',
      );
      await this.audit.record({
        tenantId,
        actorType: 'USER',
        actorId: user.userId,
        action: 'whatsapp.message.blocked',
        targetId: client.id,
        reason: decision.reason,
      });
      throw new DomainError(
        'WHATSAPP_RECIPIENT_BLOCKED',
        422,
        'Recipient is not eligible to receive WhatsApp messages',
        { reason: decision.reason },
      );
    }

    const kind: WhatsappMessageKind = input.kind ?? 'CUSTOM';
    const text = resolveWhatsappMessageText(kind, client.name, input.text, input.url);

    const sent = await this.botcenter.sendTextMessage({ instanceId, to, text, idempotencyKey });

    await this.audit.record({
      tenantId,
      actorType: 'USER',
      actorId: user.userId,
      action: 'whatsapp.message.send',
      targetId: client.id,
      reason: kind,
    });

    return { messageId: sent.messageId, status: sent.status, to, clientId: client.id, kind, text };
  }

  /**
   * Synchronizes the tenant's WhatsApp instance status and masked phone number when BotCenter
   * delivers an `instance.status` webhook event with `external_ref` matching `tenant_<uuid>`.
   */
  syncInstanceStatusFromWebhook(data: {
    instanceId: string;
    externalRef: string;
    status: BotCenterInstanceStatus;
    phoneMasked: string | null;
  }): void {
    const match = EXTERNAL_REF_TENANT_REGEX.exec(data.externalRef);
    if (!match?.[1]) return;
    const tenantId = match[1];
    const existing = this.stateCache.get(tenantId) ?? defaultTenantWhatsappState();
    const updated: StoredTenantWhatsappState = {
      ...existing,
      instanceId: data.instanceId,
      instanceStatus: data.status,
      phoneMasked: data.phoneMasked ?? existing.phoneMasked,
      updatedAt: new Date().toISOString(),
    };
    this.stateCache.set(tenantId, updated);

    void this.writeTenantState(tenantId, {
      instanceId: data.instanceId,
      instanceStatus: data.status,
      phoneMasked: data.phoneMasked ?? existing.phoneMasked,
    }).catch((err: unknown) => {
      this.logger.warn(
        { err, tenantId, instanceId: data.instanceId },
        'failed to persist webhook instance status update to platform_config',
      );
    });
  }

  getCachedTenantState(tenantId: string): StoredTenantWhatsappState | undefined {
    return this.stateCache.get(tenantId);
  }

  /** 403 when the WhatsApp add-on is not part of the tenant plan/override. */
  private assertAddOnEnabled(status: TenantWhatsappStatus): void {
    if (!status.enabled) {
      throw new ForbiddenError(
        'WhatsApp BotCenter integration is not enabled for this tenant plan',
        'WHATSAPP_FEATURE_DISABLED',
      );
    }
  }

  /** 409 when the tenant has no BotCenter instance yet; returns the instance id otherwise. */
  private assertInstanceReady(status: TenantWhatsappStatus): string {
    if (!status.instanceId) {
      throw new ConflictError(
        'WhatsApp instance has not been provisioned or connected yet',
        'WHATSAPP_INSTANCE_NOT_READY',
      );
    }
    return status.instanceId;
  }

  /** 503 when BotCenter credentials are missing in this environment. */
  private assertBotcenterConfigured(): void {
    if (!this.botcenter.isConfigured()) {
      throw new DomainError(
        'WHATSAPP_UNAVAILABLE',
        503,
        'BotCenter WhatsApp integration is not configured in this environment',
      );
    }
  }

  /** Loads a non-deleted client the principal may see (tenant-wide read or own client), else 404. */
  private async loadVisibleClient(user: UserPrincipal, tenantId: string, clientId: string) {
    const db = this.prisma.forTenant(tenantId);
    const client = await db.client.findFirst({
      where: { id: clientId, deletedAt: null },
      select: {
        id: true,
        name: true,
        phone: true,
        trainerId: true,
        status: true,
        paymentStatus: true,
      },
    });
    if (!client) {
      throw new NotFoundError('Client not found');
    }
    if (
      !hasPermission(user.permissions, 'client:read:tenant') &&
      client.trainerId !== user.userId
    ) {
      throw new NotFoundError('Client not found');
    }
    return client;
  }

  /** Finds all non-deleted clients of the tenant that match the normalized phone. */
  async findPortfolioClientsByPhone(
    tenantId: string,
    normalizedPhone: string,
  ): Promise<PortfolioClient[]> {
    const db = this.prisma.forTenant(tenantId);
    let rows: Array<{
      id: string;
      status: ClientStatus;
      paymentStatus: ClientPaymentStatus;
      phone: string | null;
    }> = [];
    if (typeof db?.client?.findMany === 'function') {
      rows = await db.client.findMany({
        where: { deletedAt: null },
        select: { id: true, status: true, paymentStatus: true, phone: true },
      });
    } else if (typeof db?.client?.findFirst === 'function') {
      const single = await db.client.findFirst({
        where: { deletedAt: null },
        select: { id: true, status: true, paymentStatus: true, phone: true },
      });
      if (single) {
        rows = [single];
      }
    }
    return rows.filter((r) => normalizeBrazilPhone(r.phone) === normalizedPhone);
  }

  /**
   * Evaluates BotCenter recipient eligibility for the bot state machine. Fail closed: returns
   * `eligible: false` on unknown tenant, disabled add-on, disabled bot, or blocked recipient.
   */
  async checkEligibility(
    externalRef: string,
    contact: string,
  ): Promise<BotCenterEligibilityResponse> {
    const match = EXTERNAL_REF_TENANT_REGEX.exec(externalRef);
    if (!match?.[1]) {
      return { eligible: false, reason: 'BOT_DISABLED' };
    }
    const tenantId = match[1];
    const tenant = await this.findTenantById(tenantId);
    if (!tenant) {
      return { eligible: false, reason: 'BOT_DISABLED' };
    }

    const [platformConfig, state] = await Promise.all([
      this.getPlatformConfig(),
      this.readTenantState(tenantId),
    ]);
    const planIncluded = platformConfig.whatsappByPlan[tenant.plan];
    const enabled = state.override !== null ? state.override : planIncluded;
    if (!enabled || !state.botPublished) {
      return { eligible: false, reason: 'BOT_DISABLED' };
    }

    const normalizedContact = normalizeBrazilPhone(contact);
    if (!normalizedContact) {
      return { eligible: false, reason: 'NOT_IN_PORTFOLIO' };
    }

    const portfolioClients = await this.findPortfolioClientsByPhone(tenantId, normalizedContact);
    const decision = this.eligibilityPolicy.evaluate(portfolioClients);
    if (!decision.eligible) {
      return { eligible: false, reason: decision.reason };
    }
    return { eligible: true, reason: null };
  }

  /** Destination in E.164: the explicit override, else the normalized client phone; 422 if invalid. */
  private resolveRecipientPhone(clientPhone: string | null, override?: string): string {
    const parsed = BotCenterPhoneNumber.safeParse(override ?? normalizeBrazilPhone(clientPhone));
    if (!parsed.success) {
      throw new DomainError(
        'WHATSAPP_CLIENT_PHONE_INVALID',
        422,
        'Client does not have a valid WhatsApp phone number in E.164 format',
      );
    }
    return parsed.data;
  }

  private async findTenantById(tenantId: string) {
    const tenantClient = this.prisma.forTenant(tenantId);
    if (tenantClient?.tenant?.findUnique) {
      const row = await tenantClient.tenant.findUnique({
        where: { id: tenantId },
        select: { id: true, plan: true },
      });
      if (row) return row;
    }
    return this.prisma.base.tenant.findUnique({
      where: { id: tenantId },
      select: { id: true, plan: true },
    });
  }

  private async readTenantState(tenantId: string): Promise<StoredTenantWhatsappState> {
    const key = tenantWhatsappConfigKey(tenantId);
    const row = await this.prisma.base.platformConfig.findUnique({
      where: { key },
    });
    if (!row?.value) {
      return this.stateCache.get(tenantId) ?? defaultTenantWhatsappState();
    }
    const parsed = parseStoredTenantWhatsappState(row.value);
    const cached = this.stateCache.get(tenantId);
    if (cached && cached.updatedAt && (!parsed.updatedAt || cached.updatedAt > parsed.updatedAt)) {
      return {
        ...parsed,
        instanceId: cached.instanceId ?? parsed.instanceId,
        instanceStatus: cached.instanceStatus ?? parsed.instanceStatus,
        phoneMasked: cached.phoneMasked ?? parsed.phoneMasked,
      };
    }
    this.stateCache.set(tenantId, parsed);
    return parsed;
  }

  private async writeTenantState(
    tenantId: string,
    patch: Partial<StoredTenantWhatsappState>,
  ): Promise<StoredTenantWhatsappState> {
    const current = await this.readTenantState(tenantId);
    const next: StoredTenantWhatsappState = {
      ...current,
      ...patch,
      updatedAt: new Date().toISOString(),
    };
    this.stateCache.set(tenantId, next);
    const key = tenantWhatsappConfigKey(tenantId);
    await this.prisma.base.platformConfig.upsert({
      where: { key },
      create: { key, value: next },
      update: { value: next },
    });
    return next;
  }
}
