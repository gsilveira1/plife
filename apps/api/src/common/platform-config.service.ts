import { Injectable } from '@nestjs/common';
import { metrics } from '@opentelemetry/api';
import { DEFAULT_PLAN_LIMITS, DEFAULT_PLAN_PRICES, PlatformConfig } from '@personallife/contracts';
import type { Plan } from '@personallife/contracts';
import { PrismaService } from '../tenancy/prisma.service';
import { getLogger } from '../telemetry/logger';
import { Clock } from './clock';

export const PLATFORM_CONFIG_KEY = 'default';

/** Time that one read of `platform_config` stays valid. Other API instances see an admin change after this time. */
export const PLATFORM_CONFIG_TTL_MS = 30_000;

export const invalidPlatformConfigCounter = metrics
  .getMeter('personallife-api')
  .createCounter('personallife.platform_config.invalid', {
    description: 'Reads of an invalid platform_config row (the defaults of the contracts apply)',
  });

/** The configuration that the API applies (RN37). */
export interface EffectivePlatformConfig {
  planLimits: Record<Plan, number | null>;
  /** Null when the row is missing or invalid: then the API does not ask the client for a new consent. */
  termsVersion: string | null;
  /** Patch 2 (section 1.3): the monthly price of each plan in centavos. `null` = not decided yet. */
  planPrices: Record<Plan, number | null>;
}

/**
 * The only reader of `platform_config` for the tenant features (review finding A5): plan limits (RN36, RN37),
 * the dashboard, and the terms version of the consent (RN20). It keeps one parsed value for
 * `PLATFORM_CONFIG_TTL_MS`. An invalid row never opens a limit: the defaults of the contracts apply,
 * and the service writes a warning and increments `personallife.platform_config.invalid`.
 */
@Injectable()
export class PlatformConfigService {
  private readonly logger = getLogger('platform-config');
  private cached: { value: EffectivePlatformConfig; expiresAt: number } | undefined;
  private pending: Promise<EffectivePlatformConfig> | undefined;
  private generation = 0;

  constructor(
    private readonly prisma: PrismaService,
    private readonly clock: Clock,
  ) {}

  async get(): Promise<EffectivePlatformConfig> {
    const now = this.clock.now().getTime();
    if (this.cached && this.cached.expiresAt > now) return this.cached.value;
    if (!this.pending) {
      const pending = this.load().finally(() => {
        if (this.pending === pending) this.pending = undefined;
      });
      this.pending = pending;
    }
    return this.pending;
  }

  async planLimitOf(plan: Plan): Promise<number | null> {
    return (await this.get()).planLimits[plan];
  }

  /** Removes the cached value. The admin config service calls it after a save. */
  invalidate(): void {
    this.generation += 1;
    this.cached = undefined;
    this.pending = undefined;
  }

  private async load(): Promise<EffectivePlatformConfig> {
    const generation = this.generation;
    const row = await this.prisma.base.platformConfig.findUnique({
      where: { key: PLATFORM_CONFIG_KEY },
    });
    const value = this.parse(row?.value);
    // A save during the read makes this value old: give it to the caller, but do not keep it.
    if (generation === this.generation) {
      this.cached = { value, expiresAt: this.clock.now().getTime() + PLATFORM_CONFIG_TTL_MS };
    }
    return value;
  }

  private parse(raw: unknown): EffectivePlatformConfig {
    const defaults = {
      planLimits: { ...DEFAULT_PLAN_LIMITS },
      termsVersion: null,
      planPrices: { ...DEFAULT_PLAN_PRICES },
    };
    if (raw === undefined || raw === null) return defaults;
    const parsed = PlatformConfig.safeParse(raw);
    if (parsed.success) return parsed.data;
    invalidPlatformConfigCounter.add(1);
    this.logger.warn(
      {
        key: PLATFORM_CONFIG_KEY,
        issues: parsed.error.issues.map((issue) => issue.path.join('.')),
      },
      'platform config row is invalid: the default plan limits apply',
    );
    return defaults;
  }
}
