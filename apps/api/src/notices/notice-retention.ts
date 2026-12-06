/** Notices plan, step 3 (decision of #20): a notice stays 90 days after its last event (`updatedAt`). */
export const NOTICE_RETENTION_DAYS = 90;

const DAY_MS = 24 * 3600 * 1000;

/** The purge deletes the notices with `updatedAt` before this instant. */
export function noticeRetentionCutoff(now: Date): Date {
  return new Date(now.getTime() - NOTICE_RETENTION_DAYS * DAY_MS);
}
