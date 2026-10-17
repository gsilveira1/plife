import { DEFAULT_PLAN_LIMITS, PlatformConfig } from '@personallife/contracts';
import type { Plan } from '@personallife/contracts';

/**
 * RN36: a tenant that reached the active client limit of its plan cannot activate one more client.
 * `limit === null` means "no limit" (STUDIO). Pure function, so the rule has a unit test without a database.
 */
export function canActivateClient(activeCount: number, limit: number | null): boolean {
  if (limit === null) return true;
  return activeCount < limit;
}

/**
 * RN37: the limits live in the platform configuration (`PlatformConfig.planLimits`), not in the code.
 * When the stored value is missing or invalid, the defaults of the contracts apply, so a broken
 * configuration row never opens the limit.
 */
export function planLimitOf(configValue: unknown, plan: Plan): number | null {
  const parsed = PlatformConfig.safeParse(configValue);
  if (parsed.success) return parsed.data.planLimits[plan];
  return DEFAULT_PLAN_LIMITS[plan];
}
