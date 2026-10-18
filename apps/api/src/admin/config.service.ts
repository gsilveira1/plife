import { Injectable } from '@nestjs/common';
import { DEFAULT_PLAN_LIMITS, DEFAULT_PLAN_PRICES, PlatformConfig } from '@personallife/contracts';
import type {
  PlatformConfig as PlatformConfigType,
  UpdatePlatformConfigRequest,
} from '@personallife/contracts';
import { AuditService } from '../audit/audit.service';
import type { UserPrincipal } from '../authz/principal';
import {
  invalidPlatformConfigCounter,
  PlatformConfigService,
} from '../common/platform-config.service';
import { getLogger } from '../telemetry/logger';
import { PlatformPrisma } from './platform-prisma';

export const PLATFORM_CONFIG_KEY = 'default';
const DEFAULT_TERMS_VERSION = '2026-10';

type Logger = ReturnType<typeof getLogger>;

function defaultConfig(): PlatformConfigType {
  return {
    planLimits: { ...DEFAULT_PLAN_LIMITS },
    termsVersion: DEFAULT_TERMS_VERSION,
    planPrices: { ...DEFAULT_PLAN_PRICES },
  };
}

/**
 * Parses the stored value. A missing row gives the defaults. An invalid row also gives the defaults,
 * but the function writes an error and increments `personallife.platform_config.invalid`.
 * A row without prices (before patch 2) reads as `DEFAULT_PLAN_PRICES`.
 */
export function storedConfigOf(raw: unknown, logger: Logger): PlatformConfigType {
  if (raw === undefined || raw === null) return defaultConfig();
  const parsed = PlatformConfig.safeParse(raw);
  if (parsed.success) return parsed.data;
  invalidPlatformConfigCounter.add(1);
  logger.error(
    {
      key: PLATFORM_CONFIG_KEY,
      issues: parsed.error.issues.map((issue) => issue.path.join('.')),
    },
    'platform config row is invalid: the admin console shows the defaults',
  );
  return defaultConfig();
}

/**
 * RN37 and RN43: the plan limits, the plan prices, and the terms version live in `platform_config`,
 * editable without a deploy. Only `platform:config:manage` reaches this service.
 */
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
    return storedConfigOf(row?.value, this.logger);
  }

  /**
   * Saves the configuration. When `planPrices` is absent, the stored prices stay. The read of the stored
   * row, the write, and the audit row are in one transaction, and `FOR UPDATE` locks the row. Thus, two
   * parallel saves cannot erase the prices of each other.
   */
  async update(
    admin: UserPrincipal,
    input: UpdatePlatformConfigRequest,
  ): Promise<PlatformConfigType> {
    const next = await this.platform.db.$transaction(async (tx) => {
      const rows = await tx.$queryRaw<{ value: unknown }[]>`
        SELECT "value" FROM "platform_config" WHERE "key" = ${PLATFORM_CONFIG_KEY} FOR UPDATE`;
      const previous = storedConfigOf(rows[0]?.value, this.logger);
      const value: PlatformConfigType = {
        planLimits: input.planLimits,
        termsVersion: input.termsVersion,
        planPrices: input.planPrices ?? previous.planPrices,
      };
      await tx.platformConfig.upsert({
        where: { key: PLATFORM_CONFIG_KEY },
        create: { key: PLATFORM_CONFIG_KEY, value },
        update: { value },
      });
      await this.audit.record(
        {
          tenantId: null,
          actorType: 'USER',
          actorId: admin.userId,
          action: 'admin.config.change',
          targetId: PLATFORM_CONFIG_KEY,
          reason: `${JSON.stringify(previous)} -> ${JSON.stringify(value)}`,
        },
        tx,
      );
      return value;
    });
    // The tenant features read the new limits, prices, and terms version now, not after the TTL of the cache.
    this.platformConfig.invalidate();
    this.logger.info(
      { termsVersion: next.termsVersion, pricesSent: input.planPrices !== undefined },
      'platform config changed',
    );
    return this.get();
  }
}
