import type { TrainerDashboard } from '@personallife/contracts';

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
