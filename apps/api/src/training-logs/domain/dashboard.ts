import { DEFAULT_PLAN_LIMITS, PlatformConfig } from '@personallife/contracts';
import type { Plan, TrainerDashboard } from '@personallife/contracts';

export const INACTIVE_AFTER_DAYS = 14;
export const SESSIONS_WINDOW_DAYS = 7;
export const INACTIVE_LIST_LIMIT = 50;

export interface ClientRef {
  id: string;
  name: string;
}

/**
 * Clients with no session in the last `days` days (phase 5). A client without any session is listed
 * first. The list is ordered by the oldest last session and limited to `INACTIVE_LIST_LIMIT` rows.
 */
export function clientsInactiveFor(
  clients: readonly ClientRef[],
  lastSessionAt: ReadonlyMap<string, Date>,
  now: Date,
  days = INACTIVE_AFTER_DAYS,
): TrainerDashboard['clientsInactiveFor14Days'] {
  const threshold = now.getTime() - days * 24 * 60 * 60 * 1000;
  return clients
    .map((client) => ({ client, last: lastSessionAt.get(client.id) ?? null }))
    .filter(({ last }) => last === null || last.getTime() <= threshold)
    .sort((a, b) => (a.last?.getTime() ?? 0) - (b.last?.getTime() ?? 0))
    .slice(0, INACTIVE_LIST_LIMIT)
    .map(({ client, last }) => ({
      clientId: client.id,
      name: client.name,
      lastSessionAt: last ? last.toISOString() : null,
    }));
}

/** RN37: the plan limit from the platform configuration row; the contract default when the row is unreadable. */
export function planLimitOf(configValue: unknown, plan: Plan): number | null {
  const parsed = PlatformConfig.safeParse(configValue);
  if (parsed.success) return parsed.data.planLimits[plan];
  return DEFAULT_PLAN_LIMITS[plan];
}
