import type { PrismaClient } from '../generated/prisma/client';

/** A connection or a transaction that can run `$executeRaw`. */
export type AdvisoryLockDb = Pick<PrismaClient, '$executeRaw'>;

/** The key of the advisory lock of the media of one owner (a tenant, or the platform for null). */
export function mediaOwnerLockKey(tenantId: string | null): string {
  return `exercise-media:${tenantId ?? 'platform'}`;
}

/**
 * Serializes the writes of the media list of one owner until the end of the transaction: the atomic
 * check of RN36 and of the quota, and (R-A8) the RepDB image import against the admin media routes for
 * the platform list. A transaction-level advisory lock works through PgBouncer in transaction mode.
 * Every writer of a media list must call this function, so that all the writers share one key.
 */
export async function lockMediaOwner(db: AdvisoryLockDb, tenantId: string | null): Promise<void> {
  await db.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${mediaOwnerLockKey(tenantId)}))`;
}
