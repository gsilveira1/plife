import { Inject, Injectable } from '@nestjs/common';
import { APP_CONFIG } from '../../config/app-config';
import type { AppConfig } from '../../config/app-config';
import type { Prisma } from '../../generated/prisma/client';
import type { JobTarget, MediaJobType, MediaProcessJobData } from '../../jobs/job-definitions';
import { MEDIA_PROCESS_JOB, mediaSweepJobKeys } from '../../jobs/job-definitions';
import { PartialJobFailureError, classifyError, errorSummary } from '../../jobs/job-errors';
import { getLogger } from '../../telemetry/logger';
import { parseRawMediaKey } from '../media-keys';
import { ObjectStoragePort } from '../object-storage.port';
import { MediaDatabases } from './media-row-store';
import type { MediaDb } from './media-row-store';
import { MEDIA_METRICS } from './media-telemetry';
import type { MediaMetrics } from './media-telemetry';
import { storageCall } from './storage-errors';
import type { PendingSweepOptions, PurgeOptions } from './sweep-rules';
import {
  STUCK_ALERT_MINUTES,
  cutoffOf,
  objectsStillUsedWhere,
  ownedRawKey,
  pendingSweepWhere,
  publicKeysOf,
  purgeDeletedWhere,
  purgeRawWhere,
  stuckWhere,
} from './sweep-rules';

/** The pg-boss insert port of the sweep `media.sweep-pending`. */
export interface MediaJobSender {
  insert(
    name: string,
    jobs: { id: string; singletonKey: string; data: MediaProcessJobData }[],
    options: { returnId: true },
  ): Promise<string[] | null>;
}

export interface SweepContext {
  target: JobTarget;
  window: string;
  now: Date;
  sender: MediaJobSender;
}

/** One page of items for each read. A run reads at most `MAX_PAGES` pages; the next window does the rest. */
export const SWEEP_PAGE = 200;
export const MAX_PAGES = 10;

interface SweepRow {
  id: string;
  rawKey: string | null;
  sha256: string | null;
}

/**
 * The work of the media sweeps (section 15.3). The primary job lists the owners with work through the admin
 * connection (all tenants); each child job works on one owner in its tenant context (or the admin
 * connection for the platform items). Each run is idempotent: a second run finds nothing to do.
 * A transient error stops the run (pg-boss retries it). A permanent error of one item does not stop the
 * other items; the run then fails as a partial failure (dead-letter queue, log, metric).
 */
@Injectable()
export class MediaSweepsService {
  private readonly logger = getLogger('media.sweeps');

  constructor(
    @Inject(APP_CONFIG) private readonly config: AppConfig,
    private readonly databases: MediaDatabases,
    private readonly storage: ObjectStoragePort,
    @Inject(MEDIA_METRICS) private readonly metrics: MediaMetrics,
  ) {}

  /** The owners (tenant ids, `null` for the platform) that have work for this sweep now. */
  async listTargets(type: MediaJobType, now: Date): Promise<JobTarget[]> {
    if (type === 'media.sweep-pending') await this.reportStuck(now);
    const rows = await this.databases.admin.exerciseMedia.findMany({
      where: this.selection(type, now),
      distinct: ['tenantId'],
      select: { tenantId: true },
    });
    return rows.map((row) => row.tenantId);
  }

  async run(type: MediaJobType, context: SweepContext): Promise<Record<string, number>> {
    switch (type) {
      case 'media.sweep-pending':
        return this.sweepPending(context);
      case 'media.purge-raw':
        return this.purgeRaw(context);
      case 'media.purge-deleted':
        return this.purgeDeleted(context);
    }
  }

  private selection(type: MediaJobType, now: Date): Prisma.ExerciseMediaWhereInput {
    switch (type) {
      case 'media.sweep-pending':
        return pendingSweepWhere(this.pendingOptions(now));
      case 'media.purge-raw':
        return purgeRawWhere(this.purgeOptions(now, this.config.MEDIA_RAW_RETENTION_DAYS));
      case 'media.purge-deleted':
        return purgeDeletedWhere(this.purgeOptions(now, this.config.MEDIA_DELETED_RETENTION_DAYS));
    }
  }

  private pendingOptions(now: Date): PendingSweepOptions {
    return {
      now,
      pendingAfterMinutes: this.config.MEDIA_PENDING_SWEEP_AFTER_MINUTES,
      staleMinutes: this.config.MEDIA_PROCESSING_STALE_MINUTES,
    };
  }

  private purgeOptions(now: Date, retentionDays: number): PurgeOptions {
    return { now, retentionDays, signedUrlTtlSeconds: this.config.MEDIA_SIGNED_URL_TTL_SECONDS };
  }

  /** Section 15.7: the gauge and the log of the alert for the items stuck for more than 15 minutes. */
  private async reportStuck(now: Date): Promise<void> {
    const stuck = await this.databases.admin.exerciseMedia.count({
      where: stuckWhere(this.pendingOptions(now)),
    });
    this.metrics.stuck(stuck);
    if (stuck > 0) {
      this.logger.warn(
        { alert: 'media.stuck', stuck, minutes: STUCK_ALERT_MINUTES },
        'exercise media items are stuck in PENDING or PROCESSING',
      );
    }
  }

  /** Reads the items of one owner in pages by id (a failed item never makes the loop read it again). */
  private async *pages(
    db: MediaDb,
    where: Prisma.ExerciseMediaWhereInput,
    target: JobTarget,
  ): AsyncGenerator<SweepRow[]> {
    let after: string | undefined;
    for (let page = 0; page < MAX_PAGES; page += 1) {
      const rows = await db.exerciseMedia.findMany({
        where: { ...where, tenantId: target, ...(after ? { id: { gt: after } } : {}) },
        select: { id: true, rawKey: true, sha256: true },
        orderBy: { id: 'asc' },
        take: SWEEP_PAGE,
      });
      if (rows.length === 0) return;
      yield rows;
      if (rows.length < SWEEP_PAGE) return;
      after = rows[rows.length - 1]!.id;
    }
  }

  /** Sends one `media.process` for each item. The singleton key skips an item with a live job. */
  private async sweepPending(context: SweepContext): Promise<Record<string, number>> {
    const where = pendingSweepWhere(this.pendingOptions(context.now));
    let found = 0;
    let enqueued = 0;
    for await (const rows of this.pages(this.databases.of(context.target), where, context.target)) {
      found += rows.length;
      const jobs = rows.map((row) => ({
        ...mediaSweepJobKeys(row.id, context.window),
        data: { mediaId: row.id, tenantId: context.target },
      }));
      const inserted = await context.sender.insert(MEDIA_PROCESS_JOB, jobs, { returnId: true });
      enqueued += inserted?.length ?? 0;
    }
    return { found, enqueued, skipped: found - enqueued };
  }

  /**
   * Deletes the raw originals and clears `rawKey`: after the retention of a processed item, and (R-S1)
   * for the deleted and FAILED items when no signed PUT can write the object again.
   */
  private async purgeRaw(context: SweepContext): Promise<Record<string, number>> {
    const db = this.databases.of(context.target);
    const where = purgeRawWhere(
      this.purgeOptions(context.now, this.config.MEDIA_RAW_RETENTION_DAYS),
    );
    return this.eachItem(db, where, context, 'raw', async (row) => {
      await this.deleteRaw(row, context.target);
      await db.exerciseMedia.updateMany({
        where: { id: row.id, tenantId: context.target, rawKey: row.rawKey },
        data: { rawKey: null },
      });
    });
  }

  /**
   * Hard-deletes the items soft-deleted before the retention, and (R-S1) the deleted items that never
   * became READY. The public objects are deleted only when no other item (any tenant) still needs them.
   * Then the raw original and the row are deleted.
   */
  private async purgeDeleted(context: SweepContext): Promise<Record<string, number>> {
    const db = this.databases.of(context.target);
    const options = this.purgeOptions(context.now, this.config.MEDIA_DELETED_RETENTION_DAYS);
    const where = purgeDeletedWhere(options);
    const cutoff = cutoffOf(context.now, options.retentionDays);
    let objectsKept = 0;
    const counts = await this.eachItem(db, where, context, 'public', async (row) => {
      if (row.sha256) {
        const users = await this.databases.admin.exerciseMedia.count({
          where: objectsStillUsedWhere(row.sha256, row.id, cutoff),
        });
        if (users === 0) {
          for (const { key } of publicKeysOf(row.sha256)) {
            await storageCall('public.delete', () => this.storage.deleteObject(key, 'public'));
          }
        } else {
          objectsKept += 1;
        }
      }
      await this.deleteRaw(row, context.target);
      await db.exerciseMedia.deleteMany({
        where: { id: row.id, tenantId: context.target, ...where },
      });
    });
    return { ...counts, objectsKept };
  }

  private async deleteRaw(row: SweepRow, target: JobTarget): Promise<void> {
    if (!row.rawKey) return;
    const key = ownedRawKey({ id: row.id, tenantId: target, rawKey: row.rawKey });
    if (!key) {
      // A key of an unknown shape, or the key of a different item, is not an object of this row:
      // only the column is cleared.
      const reason = parseRawMediaKey(row.rawKey) ? 'other item' : 'unknown shape';
      this.logger.warn({ mediaId: row.id, reason }, 'raw key not of this item; no object deleted');
      return;
    }
    await storageCall('raw.delete', () => this.storage.deleteObject(key, 'raw'));
  }

  private async eachItem(
    db: MediaDb,
    where: Prisma.ExerciseMediaWhereInput,
    context: SweepContext,
    bucket: 'raw' | 'public',
    work: (row: SweepRow) => Promise<void>,
  ): Promise<{ found: number; done: number; failed: number }> {
    let found = 0;
    let failed = 0;
    for await (const rows of this.pages(db, where, context.target)) {
      for (const row of rows) {
        found += 1;
        try {
          await work(row);
        } catch (error) {
          if (classifyError(error) === 'transient') throw error;
          failed += 1;
          this.metrics.purgeFailure(bucket);
          this.logger.error(
            { mediaId: row.id, tenantId: context.target, ...errorSummary(error) },
            'media purge of one item failed',
          );
        }
      }
    }
    if (failed > 0) throw new PartialJobFailureError(failed, found);
    return { found, done: found - failed, failed };
  }
}
