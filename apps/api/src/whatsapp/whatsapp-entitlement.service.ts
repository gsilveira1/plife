import { Injectable } from '@nestjs/common';
import { DEFAULT_WHATSAPP_BY_PLAN, WhatsappPlatformConfig } from '@personallife/contracts';
import type {
  AdminTenantWhatsappConfig,
  Plan,
  TenantWhatsappStatus,
  UpdateTenantWhatsappRequest,
  UpdateWhatsappPlatformConfigRequest,
} from '@personallife/contracts';
import { z } from 'zod';
import { AuditService } from '../audit/audit.service';
import { tenantOf } from '../authz/principal';
import type { UserPrincipal } from '../authz/principal';
import { ForbiddenError, NotFoundError } from '../common/errors/domain-error';
import { PrismaService } from '../tenancy/prisma.service';
import { getLogger } from '../telemetry/logger';
import { EvolutionClient } from './evolution-client';

export const WHATSAPP_PLATFORM_CONFIG_KEY = 'whatsapp:config';
export const DEFAULT_WHATSAPP_PRICE_CENTS = 4990;

export function tenantWhatsappConfigKey(tenantId: string): string {
  return `whatsapp:tenant:${tenantId}`;
}

/** The admin override of one tenant in `platform_config`. The state of the number is in `WhatsappSender`. */
const StoredOverride = z.object({
  override: z.boolean().nullable().default(null),
  updatedAt: z.string().nullable().default(null),
});
type StoredOverride = z.infer<typeof StoredOverride>;

interface Entitlement {
  plan: Plan;
  planIncluded: boolean;
  override: boolean | null;
  enabled: boolean;
  priceCents: number | null;
  overrideUpdatedAt: string | null;
}

/** Who can use WhatsApp: the plan of the tenant, or the override of the platform admin. */
@Injectable()
export class WhatsappEntitlementService {
  private readonly logger = getLogger('whatsapp-entitlement');

  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly evolution: EvolutionClient,
  ) {}

  async getPlatformConfig(): Promise<WhatsappPlatformConfig> {
    const row = await this.prisma.base.platformConfig.findUnique({
      where: { key: WHATSAPP_PLATFORM_CONFIG_KEY },
    });
    const defaults: WhatsappPlatformConfig = {
      whatsappByPlan: { ...DEFAULT_WHATSAPP_BY_PLAN },
      whatsappPriceCents: DEFAULT_WHATSAPP_PRICE_CENTS,
    };
    if (!row?.value) return defaults;
    const parsed = WhatsappPlatformConfig.safeParse(row.value);
    if (parsed.success) return parsed.data;
    this.logger.warn(
      { issues: parsed.error.issues.map((issue) => issue.path.join('.')) },
      'invalid whatsapp:config row in platform_config; the defaults apply',
    );
    return defaults;
  }

  async updatePlatformConfig(
    admin: UserPrincipal,
    input: UpdateWhatsappPlatformConfigRequest,
  ): Promise<WhatsappPlatformConfig> {
    const previous = await this.getPlatformConfig();
    const next: WhatsappPlatformConfig = {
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
    return next;
  }

  async getAdminTenant(tenantId: string): Promise<AdminTenantWhatsappConfig> {
    const [entitlement, sender] = await Promise.all([
      this.entitlementOf(tenantId),
      this.findSender(tenantId),
    ]);
    // ISO dates of the same format: the text order is the time order.
    const updatedAt = [entitlement.overrideUpdatedAt, sender?.updatedAt.toISOString() ?? null]
      .filter((value) => value !== null)
      .sort()
      .at(-1);
    return {
      tenantId,
      plan: entitlement.plan,
      planIncluded: entitlement.planIncluded,
      override: entitlement.override,
      enabled: entitlement.enabled,
      instanceId: sender?.instanceName ?? null,
      instanceStatus: sender?.status ?? null,
      phoneMasked: sender?.phoneMasked ?? null,
      updatedAt: updatedAt ?? null,
    };
  }

  async updateAdminTenant(
    admin: UserPrincipal,
    tenantId: string,
    input: UpdateTenantWhatsappRequest,
  ): Promise<AdminTenantWhatsappConfig> {
    await this.entitlementOf(tenantId); // 404 for an unknown tenant
    const key = tenantWhatsappConfigKey(tenantId);
    const value: StoredOverride = { override: input.enabled, updatedAt: new Date().toISOString() };
    await this.prisma.base.platformConfig.upsert({
      where: { key },
      create: { key, value },
      update: { value },
    });
    await this.audit.record({
      tenantId,
      actorType: 'USER',
      actorId: admin.userId,
      action: 'admin.tenant.whatsapp',
      targetId: tenantId,
      reason: input.reason,
    });
    return this.getAdminTenant(tenantId);
  }

  async getTenantStatus(user: UserPrincipal): Promise<TenantWhatsappStatus> {
    const tenantId = tenantOf(user);
    const [entitlement, sender] = await Promise.all([
      this.entitlementOf(tenantId),
      this.findSender(tenantId),
    ]);
    return {
      enabled: entitlement.enabled,
      plan: entitlement.plan,
      planIncluded: entitlement.planIncluded,
      override: entitlement.override,
      priceCents: entitlement.priceCents,
      configured: this.evolution.isConfigured(),
      instanceId: sender?.instanceName ?? null,
      instanceStatus: sender?.status ?? null,
      phoneMasked: sender?.phoneMasked ?? null,
    };
  }

  /** 403 when WhatsApp is not part of the plan of the tenant and has no override. */
  async assertEnabled(tenantId: string): Promise<void> {
    const { enabled } = await this.entitlementOf(tenantId);
    if (!enabled) {
      throw new ForbiddenError(
        'The WhatsApp integration is not enabled for this tenant plan',
        'WHATSAPP_FEATURE_DISABLED',
      );
    }
  }

  private async entitlementOf(tenantId: string): Promise<Entitlement> {
    const [tenant, platform, row] = await Promise.all([
      this.prisma.base.tenant.findUnique({ where: { id: tenantId }, select: { plan: true } }),
      this.getPlatformConfig(),
      this.prisma.base.platformConfig.findUnique({
        where: { key: tenantWhatsappConfigKey(tenantId) },
      }),
    ]);
    if (!tenant) throw new NotFoundError('Tenant not found');
    const stored = StoredOverride.safeParse(row?.value ?? {});
    if (!stored.success) this.logger.warn({ tenantId }, 'invalid whatsapp override row; ignored');
    const { override, updatedAt } = stored.data ?? { override: null, updatedAt: null };
    const planIncluded = platform.whatsappByPlan[tenant.plan];
    return {
      plan: tenant.plan,
      planIncluded,
      override,
      enabled: override ?? planIncluded,
      priceCents: platform.whatsappPriceCents,
      overrideUpdatedAt: updatedAt,
    };
  }

  private findSender(tenantId: string) {
    return this.prisma.forTenant(tenantId).whatsappSender.findUnique({ where: { tenantId } });
  }
}
