import { createHash } from 'node:crypto';
import { Inject, Injectable } from '@nestjs/common';
import type {
  ExerciseMediaContentType,
  MediaFailReason,
  MediaVariantName,
  StoredMediaVariants,
} from '@personallife/contracts';
import {
  REPDB_SOURCE,
  maxBytesOfContentType,
  toMediaFailReason,
  variantsBytes,
} from '@personallife/contracts';
import { Clock } from '../../common/clock';
import { APP_CONFIG } from '../../config/app-config';
import type { AppConfig } from '../../config/app-config';
import { parseMediaProcessData } from '../../jobs/job-definitions';
import { MEDIA_PROCESS_TRANSFER_SECONDS } from '../../jobs/media-queues';
import { TransientJobError, classifyError, errorSummary } from '../../jobs/job-errors';
import { getLogger } from '../../telemetry/logger';
import { PUBLIC_VARIANT_FILE, parseRawMediaKey, publicMediaKey } from '../media-keys';
import { ObjectStoragePort } from '../object-storage.port';
import type { EncodedVariant } from './image-processor';
import { skipReasonOf } from './media-claim';
import { MediaProcessingError, failReasonOf } from './media-errors';
import { MediaPipeline } from './media-pipeline';
import type { ProcessedMedia } from './media-processor';
import type { MediaRef, MediaRow } from './media-row-store';
import { MediaRowStore } from './media-row-store';
import { MediaShaLocks } from './media-sha-locks';
import { MEDIA_METRICS, withMediaSpan } from './media-telemetry';
import type { MediaMetrics, MediaOwnerLabel } from './media-telemetry';
import { storageCall } from './storage-errors';
import { lateUploadBefore, ownedRawKey } from './sweep-rules';

/** The retry state of the pg-boss job. */
export interface JobAttempt {
  retryCount: number;
  retryLimit: number;
}

export type MediaProcessOutput = Record<string, unknown> & {
  mediaId: string;
  outcome: 'ready' | 'failed' | 'skipped' | 'claim-lost' | 'deleted';
};

/** One run that holds a claim. `lease` is the claim time (the `updatedAt` that the claim wrote). */
interface ActiveRun {
  ref: MediaRef;
  lease: Date;
  /** True after the shutdown gave the item back to PENDING. The run must not write a result then. */
  released: boolean;
}

/** The result of `releaseActive`. */
export interface ReleaseResult {
  released: number;
  failed: number;
}

function releasedError(): TransientJobError {
  return new TransientJobError('The claim of the media item was released at the worker shutdown');
}

/**
 * The handler of `media.process` (payload `{ mediaId, tenantId }`, section 15.3):
 * 1. atomic claim (PENDING to PROCESSING); an item that is not claimable is a no-op (idempotent);
 * 2. read the raw original, check the content, and make the variants (sharp, ffmpeg);
 * 3. write the variants to the public bucket with content-hash keys, then READY with the metadata.
 * A bad file gives FAILED with its reason and the job completes (no retry). A transient error gives the
 * item back to PENDING and throws, so pg-boss retries the job. Another error, or the last retry, gives
 * FAILED (`PROCESSING_ERROR`) and throws, so the job goes to the dead-letter queue.
 */
@Injectable()
export class MediaProcessService {
  private readonly logger = getLogger('media.worker');
  private readonly active = new Map<string, ActiveRun>();

  constructor(
    @Inject(APP_CONFIG) private readonly config: AppConfig,
    private readonly rows: MediaRowStore,
    private readonly storage: ObjectStoragePort,
    private readonly pipeline: MediaPipeline,
    private readonly clock: Clock,
    @Inject(MEDIA_METRICS) private readonly metrics: MediaMetrics,
    private readonly shaLocks: MediaShaLocks,
  ) {}

  async handle(data: unknown, attempt: JobAttempt): Promise<MediaProcessOutput> {
    const payload = parseMediaProcessData(data);
    if (!payload) throw new Error('The payload of media.process is not valid');
    const ref: MediaRef = { mediaId: payload.mediaId, tenantId: payload.tenantId };
    const lease = this.clock.now();
    const claimed = await this.rows.claim(ref, lease, this.config.MEDIA_PROCESSING_STALE_MINUTES);
    if (!claimed) {
      const reason = skipReasonOf(await this.rows.find(ref));
      this.logger.info({ ...ref, reason }, 'media item not claimed; the job does nothing');
      return { mediaId: ref.mediaId, outcome: 'skipped', reason };
    }
    const run: ActiveRun = { ref, lease, released: false };
    this.active.set(ref.mediaId, run);
    try {
      return await this.runClaimed(run, attempt);
    } finally {
      if (this.active.get(ref.mediaId) === run) this.active.delete(ref.mediaId);
    }
  }

  /**
   * R-A4: gives the items of the active runs back to PENDING at the worker shutdown, before pg-boss fails
   * their jobs. The retry then claims the item at once (it is not "busy" until the stale window ends).
   * Each release is conditional on the claim time of the run. A failed release is logged and counted in
   * the result; the stale window gives that item back later.
   */
  async releaseActive(): Promise<ReleaseResult> {
    const result: ReleaseResult = { released: 0, failed: 0 };
    for (const run of [...this.active.values()]) {
      try {
        run.released = await this.rows.release(run.ref, run.lease);
        if (run.released) result.released += 1;
      } catch (error) {
        result.failed += 1;
        this.logger.error(
          { ...run.ref, ...errorSummary(error) },
          'media claim release at shutdown failed',
        );
      }
    }
    return result;
  }

  private async runClaimed(run: ActiveRun, attempt: JobAttempt): Promise<MediaProcessOutput> {
    const { ref } = run;
    const owner: MediaOwnerLabel = ref.tenantId === null ? 'platform' : 'tenant';
    return withMediaSpan({ 'media.id': ref.mediaId, 'media.owner': owner }, async (span) => {
      const started = Date.now();
      let kind = 'UNKNOWN';
      let row: MediaRow | null = null;
      const finish = (outcome: string): void => {
        span.setAttribute('media.kind', kind);
        span.setAttribute('media.outcome', outcome);
        this.metrics.processDuration(Date.now() - started, kind, outcome);
      };
      try {
        row = await this.rows.find(ref);
        if (!row) throw new MediaProcessingError('UPLOAD_MISSING', 'row');
        kind = row.kind;
        const result = await this.processClaimed(run, row, owner);
        kind = result.kind ?? kind;
        if (run.released) throw releasedError();
        finish(result.outcome);
        return result.output;
      } catch (error) {
        if (!run.released && (await this.deletedDuringRun(ref))) {
          finish('deleted');
          return this.stopDeleted(run, errorSummary(error));
        }
        finish('error');
        return this.onError(run, row, error, attempt, kind, owner);
      }
    });
  }

  private async processClaimed(
    run: ActiveRun,
    row: MediaRow,
    owner: MediaOwnerLabel,
  ): Promise<{ outcome: string; kind?: string; output: MediaProcessOutput }> {
    const { ref } = run;
    const raw = await this.readRaw(row);
    const sha256 = createHash('sha256').update(raw.bytes).digest('hex');
    const processed = await this.pipeline.process({
      bytes: raw.bytes,
      declaredType: raw.declaredType,
      rowKind: row.kind === 'VIDEO' ? 'VIDEO' : 'IMAGE',
      repdb: row.tenantId === null && row.source === REPDB_SOURCE,
    });
    if (await this.deletedDuringRun(ref)) {
      // No public object for a deleted item.
      return { outcome: 'deleted', output: await this.stopDeleted(run, { step: 'after.process' }) };
    }
    // R-A7: under the lock of the hash, the purge cannot read the users between the hash write and the
    // checks of the existing objects, so it never deletes an object that this run did not write again.
    const variants = await this.shaLocks.withLocks(
      [sha256],
      MEDIA_PROCESS_TRANSFER_SECONDS * 1000,
      async () => {
        await this.rows.recordSha(ref, sha256, run.lease);
        return this.storeVariants(sha256, processed);
      },
    );
    const bytes = variantsBytes(variants);
    const processedAt = this.clock.now();
    const written = await this.rows.markReady(ref, {
      kind: processed.kind,
      variants,
      bytes,
      durationSec: processed.durationSec,
      sha256,
      processedAt,
    });
    if (!written && (await this.deletedDuringRun(ref))) {
      // The hash stays on the deleted row: `media.purge-deleted` deletes the objects with no user.
      return { outcome: 'deleted', output: await this.stopDeleted(run, { step: 'ready.write' }) };
    }
    if (!written) {
      // A different run took the stale claim and wrote its result first. The objects are the same.
      this.logger.warn({ ...ref }, 'media item changed during the processing; result not written');
      return { outcome: 'claim-lost', output: { mediaId: ref.mediaId, outcome: 'claim-lost' } };
    }
    this.metrics.processed(processed.kind, owner);
    this.metrics.timeToReady(processedAt.getTime() - row.createdAt.getTime(), processed.kind);
    this.metrics.storedBytes(bytes, owner, ref.tenantId);
    this.logger.info(
      { ...ref, kind: processed.kind, bytes, durationSec: processed.durationSec },
      'media item ready',
    );
    return {
      outcome: 'ready',
      kind: processed.kind,
      output: {
        mediaId: ref.mediaId,
        outcome: 'ready',
        kind: processed.kind,
        bytes,
        variants: Object.keys(variants),
      },
    };
  }

  /**
   * True when the API soft-deleted the item during this run (it then also deletes the raw object). A
   * failed read is logged and gives false: the normal error path continues.
   */
  private async deletedDuringRun(ref: MediaRef): Promise<boolean> {
    try {
      const current = await this.rows.find(ref);
      return current === null || current.deletedAt !== null;
    } catch (error) {
      this.logger.error({ ...ref, ...errorSummary(error) }, 'media item delete check failed');
      return false;
    }
  }

  /**
   * Ends the run of an item that the API deleted during the processing. This is not a failure: no FAILED
   * write, no error log, and the job completes (the duration metric has the outcome `deleted`). The claim
   * goes back to PENDING, so `media.purge-deleted` can remove the deleted row and its objects.
   */
  private async stopDeleted(
    run: ActiveRun,
    details: Record<string, unknown>,
  ): Promise<MediaProcessOutput> {
    const released = await this.rows.releaseDeleted(run.ref).catch((error: unknown) => {
      // The stale claim time-out ends the claim later; the purge then removes the row.
      this.logger.error({ ...run.ref, ...errorSummary(error) }, 'media claim release failed');
      return false;
    });
    this.logger.info(
      { ...run.ref, released, ...details },
      'media item deleted during the processing; the job stops',
    );
    return { mediaId: run.ref.mediaId, outcome: 'deleted' };
  }

  /** The raw original, after the checks of the key and of the size (RN40) before the download. */
  private async readRaw(
    row: MediaRow,
  ): Promise<{ bytes: Buffer; declaredType: ExerciseMediaContentType }> {
    if (!row.rawKey) throw new MediaProcessingError('UPLOAD_MISSING', 'raw.key');
    const parsed = parseRawMediaKey(row.rawKey);
    if (!parsed || parsed.mediaId !== row.id || parsed.tenantId !== row.tenantId) {
      throw new MediaProcessingError('UNSUPPORTED_TYPE', 'raw.key');
    }
    const key = row.rawKey;
    const head = await storageCall('raw.head', () => this.storage.headObject('raw', key));
    if (!head) throw new MediaProcessingError('UPLOAD_MISSING', 'raw.head');
    if (head.sizeBytes > maxBytesOfContentType(parsed.contentType)) {
      throw new MediaProcessingError('TOO_LARGE', 'raw.head');
    }
    const bytes = await storageCall('raw.get', () => this.storage.getObject('raw', key));
    if (!bytes) throw new MediaProcessingError('UPLOAD_MISSING', 'raw.get');
    return { bytes, declaredType: parsed.contentType };
  }

  /**
   * Writes each variant to the public bucket with the key `ex/<sha256>/<variant>.<ext>` and the immutable
   * cache header. A key that exists already is not written again: the objects never change, and a
   * different item with the same file shares them.
   */
  private async storeVariants(
    sha256: string,
    processed: ProcessedMedia,
  ): Promise<StoredMediaVariants> {
    const stored: StoredMediaVariants = {};
    const entries = Object.entries(processed.variants) as [MediaVariantName, EncodedVariant][];
    for (const [name, variant] of entries) {
      const key = publicMediaKey(sha256, name);
      const existing = await storageCall('public.head', () =>
        this.storage.headObject('public', key),
      );
      if (!existing) {
        await storageCall('public.put', () =>
          this.storage.putObject({
            bucket: 'public',
            key,
            body: variant.body,
            contentType: PUBLIC_VARIANT_FILE[name].contentType,
          }),
        );
      }
      stored[name] = {
        key,
        width: variant.width,
        height: variant.height,
        bytes: existing?.sizeBytes ?? variant.body.length,
      };
    }
    return stored;
  }

  private async onError(
    run: ActiveRun,
    row: MediaRow | null,
    error: unknown,
    attempt: JobAttempt,
    kind: string,
    owner: MediaOwnerLabel,
  ): Promise<MediaProcessOutput> {
    const { ref } = run;
    const summary = errorSummary(error);
    if (run.released) {
      // The shutdown gave the item back to PENDING: no FAILED write, and pg-boss retries the job.
      this.logger.warn({ ...ref, ...summary }, 'media run stopped after its claim was released');
      throw error instanceof TransientJobError ? error : releasedError();
    }
    if (error instanceof MediaProcessingError) {
      const reason = toMediaFailReason(error.reason) ?? 'PROCESSING_ERROR';
      await this.fail(ref, row, reason, kind, owner, { step: error.step, ...summary });
      return { mediaId: ref.mediaId, outcome: 'failed', reason, step: error.step };
    }
    if (classifyError(error) === 'transient' && attempt.retryCount < attempt.retryLimit) {
      const released = await this.rows.release(ref, run.lease).catch((releaseError: unknown) => {
        // The stale claim time-out gives the item back later; the retry then claims it.
        this.logger.error({ ...ref, ...errorSummary(releaseError) }, 'media claim release failed');
        return false;
      });
      this.logger.warn(
        { ...ref, ...summary, released },
        'media processing failed with a transient error',
      );
      throw error;
    }
    await this.fail(ref, row, failReasonOf(error), kind, owner, summary);
    throw error;
  }

  private async fail(
    ref: MediaRef,
    row: MediaRow | null,
    reason: MediaFailReason,
    kind: string,
    owner: MediaOwnerLabel,
    details: Record<string, unknown>,
  ): Promise<void> {
    const now = this.clock.now();
    const written = await this.rows.markFailed(ref, reason, now);
    this.metrics.failed(reason, kind, owner);
    // No file name and no message: the codes and the step are enough to find the cause (RC05).
    this.logger.warn({ ...ref, reason, kind, written, ...details }, 'media item failed');
    if (written && row) await this.discardRaw(ref, row, now);
  }

  /**
   * R-S1: a FAILED item never becomes public, so its raw original has no use. The worker deletes it at
   * once (best effort). While the signed URL of the row can still write the object (TTL plus a margin),
   * the row keeps `rawKey`, so `media.purge-raw` deletes the object of a late PUT. A failed delete is
   * logged and counted; `media.purge-raw` tries again.
   */
  private async discardRaw(ref: MediaRef, row: MediaRow, now: Date): Promise<void> {
    const key = ownedRawKey(row);
    if (!key) return;
    try {
      await storageCall('raw.delete', () => this.storage.deleteObject(key, 'raw'));
      if (row.createdAt < lateUploadBefore(now, this.config.MEDIA_SIGNED_URL_TTL_SECONDS)) {
        await this.rows.clearRawKey(ref, key);
      }
    } catch (error) {
      this.metrics.purgeFailure('raw');
      this.logger.error(
        { ...ref, ...errorSummary(error) },
        'raw original of a failed media item not deleted; media.purge-raw tries again',
      );
    }
  }
}
