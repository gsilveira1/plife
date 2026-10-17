export const INACTIVE_AFTER_DAYS = 14;
export const SESSIONS_WINDOW_DAYS = 7;
export const INACTIVE_LIST_LIMIT = 50;

const DAY_MS = 24 * 60 * 60 * 1000;

/** One row of the inactive client query of the dashboard (phase 5). */
export interface InactiveClientRow {
  clientId: string;
  name: string;
  lastSessionAt: Date | null;
}

/**
 * The time `days` days before `now`. The dashboard counts the sessions since `daysBefore(now, 7)`.
 * A client is inactive when the last session is at or before `daysBefore(now, 14)`.
 */
export function daysBefore(now: Date, days: number): Date {
  return new Date(now.getTime() - days * DAY_MS);
}
