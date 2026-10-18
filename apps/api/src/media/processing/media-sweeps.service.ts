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
import { MediaShaLocks } from './media-sha-locks';
import { MEDIA_METRICS } from './media-telemetry';
import type { MediaMetrics, MediaOwnerLabel } from './media-telemetry';
import { storageCall } from './storage-errors';
import type { PendingSweepOptions, PurgeOptions } from './sweep-rules';
import {
  STUCK_ALERT_MINUTES,
  cutoffOf,
  objectsStillUsedWhere,
  ownedRawKey,
  pendingBefore,
  pendingSweepWhere,
  publicKeysOf,
  purgeDeletedWhere,
  purgeRawWhere,
  rawKeyCandidates,
  stuckWhere,
  uploadMissingBefore,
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

/** R-A7: the purge locks at most this number of hashes in one transaction (short lock times). */
export const PURGE_LOCK_CHUNK = 50;
/** The time limit of one lock transaction of the purge (the reads and the deletes of the public objects). */
const PURGE_LOCK_TIMEOUT_MS = 120_000;

interface SweepRow {
  id: string;
  rawKey: string | null;
  sha256: string | null;
  status: 'PENDING' | 'PROCESSING' | 'READY' | 'FAILED';
  kind: 'IMAGE' | 'VIDEO' | 'YOUTUBE';
  createdAt: Date;
}

const SWEEP_ROW_SELECT = {
  id: true,
  rawKey: true,
  sha256: true,
  status: true,
  kind: true,
  createdAt: true,
} as const;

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
    private readonly shaLocks: MediaShaLocks,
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
      uploadMissingBefore: uploadMissingBefore(now, this.config.MEDIA_SIGNED_URL_TTL_SECONDS),
      pendingAfterMinutes: this.config.MEDIA_PENDING_SWEEP_AFTER_MINUTES,
      staleMinutes: this.config.MEDIA_PROCESSING_STALE_MINUTES,
    };
  }

  private purgeOptions(now: Date, retentionDays: number): PurgeOptions {
    return {
      now,
      retentionDays,
      signedUrlTtlSeconds: this.config.MEDIA_SIGNED_URL_TTL_SECONDS,
      staleMinutes: this.config.MEDIA_PROCESSING_STALE_MINUTES,
    };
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
        select: SWEEP_ROW_SELECT,
        orderBy: { id: 'asc' },
        take: SWEEP_PAGE,
      });
      if (rows.length === 0) return;
      yield rows;
      if (rows.length < SWEEP_PAGE) return;
      after = rows[rows.length - 1]!.id;
    }
  }

  /**
   * Sends one `media.process` for each item. The singleton key skips an item with a live job.
   * R-A3: a PENDING item past its signed URL time with no raw object becomes FAILED (`UPLOAD_MISSING`)
   * at once, so it holds no quota and no slot until the processing sweep.
   */
  private async sweepPending(context: SweepContext): Promise<Record<string, number>> {
    const options = this.pendingOptions(context.now);
    const db = this.databases.of(context.target);
    const counts = { found: 0, enqueued: 0, skipped: 0, missing: 0, failed: 0 };
    for await (const rows of this.pages(db, pendingSweepWhere(options), context.target)) {
      counts.found += rows.length;
      const toSend: SweepRow[] = [];
      for (const row of rows) {
        try {
          if (await this.failIfUploadMissing(db, row, options, context.target)) {
            counts.missing += 1;
          } else if (row.status === 'PROCESSING' || row.createdAt < pendingBefore(options)) {
            toSend.push(row);
          }
        } catch (error) {
          if (classifyError(error) === 'transient') throw error;
          counts.failed += 1;
          this.logger.error(
            { mediaId: row.id, tenantId: context.target, ...errorSummary(error) },
            'media upload check of one item failed',
          );
        }
      }
      const jobs = toSend.map((row) => ({
        ...mediaSweepJobKeys(row.id, context.window),
        data: { mediaId: row.id, tenantId: context.target },
      }));
      const inserted =
        jobs.length > 0
          ? await context.sender.insert(MEDIA_PROCESS_JOB, jobs, { returnId: true })
          : [];
      counts.enqueued += inserted?.length ?? 0;
      counts.skipped += toSend.length - (inserted?.length ?? 0);
    }
    if (counts.failed > 0) throw new PartialJobFailureError(counts.failed, counts.found);
    return counts;
  }

  /**
   * R-A3: true when the item was PENDING past its signed URL time with no raw object and is now FAILED.
   * The row keeps `rawKey`: `media.purge-raw` deletes the object of a late upload.
   */
  private async failIfUploadMissing(
    db: MediaDb,
    row: SweepRow,
    options: PendingSweepOptions,
    target: JobTarget,
  ): Promise<boolean> {
    if (row.status !== 'PENDING' || row.createdAt >= options.uploadMissingBefore) return false;
    const key = ownedRawKey({ id: row.id, tenantId: target, rawKey: row.rawKey });
    // A key of a different shape or item: `media.process` marks the item FAILED with its reason.
    if (!key) return false;
    const head = await storageCall('raw.head', () => this.storage.headObject('raw', key));
    if (head) return false;
    const result = await db.exerciseMedia.updateMany({
      where: {
        id: row.id,
        tenantId: target,
        status: 'PENDING',
        deletedAt: null,
        createdAt: { lt: options.uploadMissingBefore },
      },
      data: { status: 'FAILED', failReason: 'UPLOAD_MISSING', processedAt: options.now },
    });
    if (result.count !== 1) return false;
    const owner: MediaOwnerLabel = target === null ? 'platform' : 'tenant';
    this.metrics.failed('UPLOAD_MISSING', row.kind, owner);
    this.logger.warn(
      { mediaId: row.id, tenantId: target, reason: 'UPLOAD_MISSING', kind: row.kind },
      'media item failed: no upload arrived before the end of the signed URL',
    );
    return true;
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
   * became READY. For each page, the public objects of a hash are deleted only when no other item (any
   * tenant) still needs them (R-A10: one grouped query for the hashes; R-A7: under the hash locks).
   * Then the raw original and the row are deleted.
   */
  private async purgeDeleted(context: SweepContext): Promise<Record<string, number>> {
    const db = this.databases.of(context.target);
    const options = this.purgeOptions(context.now, this.config.MEDIA_DELETED_RETENTION_DAYS);
    const where = purgeDeletedWhere(options);
    const cutoff = cutoffOf(context.now, options.retentionDays);
    let objectsKept = 0;
    let publicDeletes = new Map<string, unknown>();
    const counts = await this.eachItem(
      db,
      where,
      context,
      'public',
      async (row) => {
        if (row.sha256 && publicDeletes.has(row.sha256)) throw publicDeletes.get(row.sha256);
        if (row.status === 'READY') {
          await this.deleteRaw(row, context.target);
        } else {
          await this.deleteRawCandidates(row, context.target);
        }
        await db.exerciseMedia.deleteMany({
          where: { id: row.id, tenantId: context.target, ...where },
        });
      },
      async (rows) => {
        const result = await this.deleteUnusedPublicObjects(rows, cutoff);
        objectsKept += result.kept;
        publicDeletes = result.failures;
      },
    );
    return { ...counts, objectsKept };
  }

  /**
   * Deletes the public objects of the hashes of one page that no other item uses. Returns the number of
   * rows whose objects stay, and the permanent delete error of each hash that failed (the rows of that
   * hash stay for the next run). A transient error stops the run (pg-boss retries it).
   */
  private async deleteUnusedPublicObjects(
    rows: SweepRow[],
    cutoff: Date,
  ): Promise<{ kept: number; failures: Map<string, unknown> }> {
    const shas = [...new Set(rows.flatMap((row) => (row.sha256 ? [row.sha256] : [])))];
    const pageIds = rows.map((row) => row.id);
    const used = new Set<string>();
    const failures = new Map<string, unknown>();
    for (let start = 0; start < shas.length; start += PURGE_LOCK_CHUNK) {
      const chunk = shas.slice(start, start + PURGE_LOCK_CHUNK);
      await this.shaLocks.withLocks(chunk, PURGE_LOCK_TIMEOUT_MS, async (tx) => {
        const users = await tx.exerciseMedia.groupBy({
          by: ['sha256'],
          where: objectsStillUsedWhere(chunk, pageIds, cutoff),
        });
        for (const user of users) if (user.sha256) used.add(user.sha256);
        for (const sha256 of chunk) {
          if (used.has(sha256)) continue;
          try {
            for (const { key } of publicKeysOf(sha256)) {
              await storageCall('public.delete', () => this.storage.deleteObject(key, 'public'));
            }
          } catch (error) {
            if (classifyError(error) === 'transient') throw error;
            failures.set(sha256, error);
          }
        }
      });
    }
    const kept = rows.filter((row) => row.sha256 && used.has(row.sha256)).length;
    return { kept, failures };
  }

  /**
   * R-S1: deletes every raw key that the object of a non-READY row can have, also when `rawKey` is null.
   * The API clears `rawKey` when it deletes the item, but a late signed PUT can make the object again.
   */
  private async deleteRawCandidates(row: SweepRow, target: JobTarget): Promise<void> {
    for (const key of rawKeyCandidates({ id: row.id, tenantId: target, rawKey: row.rawKey })) {
      await storageCall('raw.delete', () => this.storage.deleteObject(key, 'raw'));
    }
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
    preparePage?: (rows: SweepRow[]) => Promise<void>,
  ): Promise<{ found: number; done: number; failed: number }> {
    let found = 0;
    let failed = 0;
    for await (const rows of this.pages(db, where, context.target)) {
      await preparePage?.(rows);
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
