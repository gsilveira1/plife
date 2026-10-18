import { Injectable } from '@nestjs/common';
import { DEFAULT_PLAN_LIMITS, DEFAULT_PLAN_PRICES, PlatformConfig } from '@personallife/contracts';
import type { PlatformConfig as PlatformConfigType } from '@personallife/contracts';
import { AuditService } from '../audit/audit.service';
import type { UserPrincipal } from '../authz/principal';
import { PlatformConfigService } from '../common/platform-config.service';
import { getLogger } from '../telemetry/logger';
import { PlatformPrisma } from './platform-prisma';

export const PLATFORM_CONFIG_KEY = 'default';
const DEFAULT_TERMS_VERSION = '2026-10';

/** RN37: the plan limits and the terms version live in `platform_config`, editable without a deploy. */
@Injectable()
export class ConfigService {
  private readonly logger = getLogger('admin');

  constructor(
    private readonly platform: PlatformPrisma,
    private readonly audit: AuditService,
    private readonly platformConfig: PlatformConfigService,
  ) {}

  async get(): Promise<PlatformConfigType> {
    const row = await this.platform.db.platformConfig.findUnique({
      where: { key: PLATFORM_CONFIG_KEY },
    });
    const parsed = row ? PlatformConfig.safeParse(row.value) : null;
    if (parsed?.success) return parsed.data;
    if (row) this.logger.error({ key: PLATFORM_CONFIG_KEY }, 'platform config row is invalid');
    return {
      planLimits: { ...DEFAULT_PLAN_LIMITS },
      termsVersion: DEFAULT_TERMS_VERSION,
      planPrices: { ...DEFAULT_PLAN_PRICES },
    };
  }

  async update(admin: UserPrincipal, input: PlatformConfigType): Promise<PlatformConfigType> {
    const previous = await this.get();
    await this.platform.db.$transaction(async (tx) => {
      await tx.platformConfig.upsert({
        where: { key: PLATFORM_CONFIG_KEY },
        create: { key: PLATFORM_CONFIG_KEY, value: input },
        update: { value: input },
      });
      await this.audit.record(
        {
          tenantId: null,
          actorType: 'USER',
          actorId: admin.userId,
          action: 'admin.config.change',
          targetId: PLATFORM_CONFIG_KEY,
          reason: `${JSON.stringify(previous)} -> ${JSON.stringify(input)}`,
        },
        tx,
      );
    });
    // The tenant features read the new limits and terms version now, not after the TTL of the cache.
    this.platformConfig.invalidate();
    this.logger.info({ termsVersion: input.termsVersion }, 'platform config changed');
    return this.get();
  }
}
