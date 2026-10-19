import { Injectable } from '@nestjs/common';
import type {
  PlatformConfig as PlatformConfigType,
  UpdatePlatformConfigRequest,
} from '@personallife/contracts';
import { AuditService } from '../audit/audit.service';
import type { UserPrincipal } from '../authz/principal';
import {
  PLATFORM_CONFIG_KEY,
  PlatformConfigService,
  effectiveDefaults,
  parsePlatformConfig,
} from '../common/platform-config.service';
import { getLogger } from '../telemetry/logger';
import { PlatformPrisma } from './platform-prisma';

/** The terms version that the form of the admin console shows when the row is missing or invalid. */
const DEFAULT_TERMS_VERSION = '2026-10';

type Logger = ReturnType<typeof getLogger>;

function defaultConfig(): PlatformConfigType {
  return { ...effectiveDefaults(), termsVersion: DEFAULT_TERMS_VERSION };
}

/** The stored value for the admin console: `parsePlatformConfig` with the defaults of the form. */
export function storedConfigOf(raw: unknown, logger: Logger): PlatformConfigType {
  return parsePlatformConfig(raw, defaultConfig, logger);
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
