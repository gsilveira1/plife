import { Injectable } from '@nestjs/common';
import { PlatformPrisma } from '../../admin/platform-prisma';
import type { MediaDb } from './media-row-store';

/** Time to wait for a connection of the admin pool before the lock transaction starts. */
const LOCK_MAX_WAIT_MS = 10_000;

/**
 * R-A7: the transaction locks of the content hashes (`pg_advisory_xact_lock`). The worker holds the lock
 * of a hash from the sha256 write to the end of the upload of the variants. The purge holds the locks of
 * its hashes while it reads the other users and deletes the public objects. So the purge never deletes
 * an object that a worker found a moment ago and did not write again.
 * The locks are transaction locks on the admin connection, so a pooler in transaction mode keeps them
 * correct, and the end of the transaction (also a rollback or a lost connection) releases them.
 */
@Injectable()
export class MediaShaLocks {
  constructor(private readonly platform: PlatformPrisma) {}

  /**
   * Runs `fn` while this transaction holds the lock of each hash. The locks are taken in the order of
   * their keys, so two purges with common hashes cannot cause a deadlock. `fn` gets the transaction
   * client: a read through it sees the rows that the other lock holders committed.
   */
  async withLocks<T>(
    shas: readonly string[],
    timeoutMs: number,
    fn: (db: MediaDb) => Promise<T>,
  ): Promise<T> {
    const values = [...new Set(shas)].sort();
    return this.platform.db.$transaction(
      async (tx) => {
        if (values.length > 0) {
          await tx.$executeRaw`
            SELECT pg_advisory_xact_lock(locks.key)
            FROM (
              SELECT DISTINCT hashtext('media-sha:' || value) AS key
              FROM unnest(${values}::text[]) AS value
              ORDER BY key
            ) AS locks`;
        }
        return fn(tx);
      },
      { timeout: timeoutMs, maxWait: LOCK_MAX_WAIT_MS },
    );
  }
}
