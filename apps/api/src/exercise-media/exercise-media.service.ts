import { randomUUID } from 'node:crypto';
import { Inject, Injectable } from '@nestjs/common';
import { mediaKindOfContentType, parseYoutubeId } from '@personallife/contracts';
import type {
  AddYoutubeMediaRequest,
  CreateExerciseMediaUploadRequest,
  CreateExerciseMediaUploadResponse,
  ExerciseMedia,
  ExerciseMediaListResponse,
  MediaKind,
  TenantStorageUsage,
} from '@personallife/contracts';
import { AuditService } from '../audit/audit.service';
import { Clock } from '../common/clock';
import {
  ConflictError,
  DomainError,
  ForbiddenError,
  NotFoundError,
  ValidationError,
} from '../common/errors/domain-error';
import { APP_CONFIG } from '../config/app-config';
import type { AppConfig } from '../config/app-config';
import type { ExerciseMedia as ExerciseMediaRow } from '../generated/prisma/client';
import { errorSummary } from '../jobs/job-errors';
import { parseRawMediaKey, rawMediaKey } from '../media/media-keys';
import { ObjectStoragePort } from '../media/object-storage.port';
import type { TenantTx } from '../tenancy/prisma.service';
import { getLogger } from '../telemetry/logger';
import { splitByOwner, toListResponse } from './exercise-media.mapper';
import { exerciseMediaMetrics } from './exercise-media.metrics';
import { ExerciseMediaPolicy } from './exercise-media.policy';
import { ExerciseMediaReader } from './exercise-media.reader';
import { ExerciseMediaRepository } from './exercise-media.repository';
import {
  assertFileSize,
  assertInFlightFree,
  assertMediaSlotFree,
  assertOrderMatches,
  assertQuota,
  nextPosition,
  quotaOf,
  uploadedSizeRefusal,
} from './exercise-media.rules';
import type { StorageQuota } from './exercise-media.rules';
import type { MediaOwnerScope } from './media-owner-scope';
import { MediaProcessQueue } from './media-process.queue';

type AuditVerb = 'upload' | 'youtube' | 'reorder' | 'delete';

/** The reason code of a refusal for the metric: the `reason` extension member, else the error code. */
function reasonOf(error: DomainError): string {
  const reason = error.extensions['reason'];
  return typeof reason === 'string' ? reason : error.code;
}

/**
 * Exercise media (patch 1, RN36 to RN42). One service for the two owners: the `MediaOwnerScope` gives the
 * owner and the connection (tenant connection with RLS, or the admin connection for the platform media).
 * The writes of one owner hold the advisory lock of the owner, so RN36 and the quota are atomic checks.
 */
@Injectable()
export class ExerciseMediaService {
  private readonly logger = getLogger('exercise-media');

  constructor(
    private readonly repository: ExerciseMediaRepository,
    private readonly reader: ExerciseMediaReader,
    private readonly storage: ObjectStoragePort,
    private readonly queue: MediaProcessQueue,
    private readonly audit: AuditService,
    private readonly clock: Clock,
    @Inject(APP_CONFIG) private readonly config: AppConfig,
  ) {}

  /**
   * `POST .../media/uploads`: RN36, RN40, the limit of items in processing and the quota of the plan
   * (tenant only, R-S3 and section 15.3, under the lock of the owner), and RN42 (the contract
   * needs `rightsConfirmed: true`). Creates the PENDING item and gives a pre-signed PUT into the raw
   * bucket, signed for the exact size. Until the worker writes the variants, `bytes` holds the declared size.
   */
  async createUpload(
    scope: MediaOwnerScope,
    exerciseId: string,
    input: CreateExerciseMediaUploadRequest,
  ): Promise<CreateExerciseMediaUploadResponse> {
    const kind = mediaKindOfContentType(input.contentType);
    return this.withRefusalMetric(scope, kind, async () => {
      assertFileSize(input.contentType, input.sizeBytes);
      const result = await scope.transaction(async (db) => {
        await this.prepareNewItem(db, scope, exerciseId);
        if (scope.tenantId !== null) {
          assertInFlightFree(
            await this.repository.countInFlight(db, scope.tenantId),
            this.config.MEDIA_MAX_IN_FLIGHT_PER_TENANT,
          );
          assertQuota(await this.quotaIn(db, scope.tenantId), input.sizeBytes);
        }
        const mediaId = randomUUID();
        const rawKey = rawMediaKey(scope.tenantId, mediaId, input.contentType);
        await this.repository.create(db, {
          id: mediaId,
          tenantId: scope.tenantId,
          exerciseId,
          kind,
          status: 'PENDING',
          position: nextPosition(await this.repository.maxPosition(db, exerciseId, scope.tenantId)),
          rawKey,
          bytes: input.sizeBytes,
          caption: input.caption ?? null,
          createdById: scope.actorId,
        });
        // Signed inside the transaction: if the storage refuses, the item is not created.
        const upload = await this.storage.presignUpload({
          bucket: 'raw',
          key: rawKey,
          contentType: input.contentType,
          sizeBytes: input.sizeBytes,
          expiresInSeconds: this.config.MEDIA_SIGNED_URL_TTL_SECONDS,
        });
        await this.recordAudit(db, scope, 'upload', mediaId);
        return {
          mediaId,
          uploadUrl: upload.url,
          headers: upload.headers,
          expiresAt: upload.expiresAt.toISOString(),
        };
      });
      exerciseMediaMetrics.upload({ owner: scope.owner, outcome: 'requested', kind });
      this.logger.info(
        { owner: scope.owner, tenantId: scope.tenantId, mediaId: result.mediaId, kind },
        'exercise media upload issued',
      );
      return result;
    });
  }

  /**
   * `POST .../media/:mediaId/complete`: checks the stored original (it exists, and it is not larger than
   * the declared size or the RN40 limit), then sends `media.process`. Idempotent:
   * - the job id comes from the media id, so a second send inserts nothing;
   * - only a PENDING item is sent; after the worker starts (PROCESSING, READY, FAILED) the call only
   *   returns the item.
   * If the queue is not available, the item stays PENDING (error log and metric) and a new call sends it.
   */
  async complete(
    scope: MediaOwnerScope,
    exerciseId: string,
    mediaId: string,
  ): Promise<ExerciseMedia> {
    const row = await scope.transaction((db) => this.requireOwned(db, scope, exerciseId, mediaId));
    if (row.kind === 'YOUTUBE') throw new ConflictError('A YouTube item has no upload to confirm');
    if (row.status !== 'PENDING') return this.toDto(row);
    return this.withRefusalMetric(scope, row.kind, async () => {
      const parsedKey = row.rawKey ? parseRawMediaKey(row.rawKey) : null;
      if (!row.rawKey || !parsedKey) throw new ConflictError('The item has no original file');
      const stored = await this.storage.headObject('raw', row.rawKey);
      if (!stored) {
        throw new DomainError(
          'CONFLICT',
          409,
          'The file is not in the storage. Upload the file, then confirm.',
          { reason: 'UPLOAD_MISSING' },
        );
      }
      const refusal = uploadedSizeRefusal(parsedKey.contentType, row.bytes, stored.sizeBytes);
      if (refusal) await this.refuseStoredFile(scope, row, refusal);
      const updated =
        stored.sizeBytes === row.bytes
          ? row
          : await scope.transaction((db) =>
              this.repository.setUploadedBytes(db, row.id, stored.sizeBytes),
            );
      await this.sendToProcessing(scope, row);
      return this.toDto(updated);
    });
  }

  /** `POST .../media/youtube`: RN36 and RN42; the item is READY at once, with no bytes. */
  async addYoutube(
    scope: MediaOwnerScope,
    exerciseId: string,
    input: AddYoutubeMediaRequest,
  ): Promise<ExerciseMedia> {
    return this.withRefusalMetric(scope, 'YOUTUBE', async () => {
      const youtubeId = parseYoutubeId(input.url);
      if (!youtubeId) {
        throw new ValidationError('Not a YouTube video URL', [
          { path: 'url', message: 'Must be a video URL of youtube.com or youtu.be' },
        ]);
      }
      const row = await scope.transaction(async (db) => {
        await this.prepareNewItem(db, scope, exerciseId);
        const created = await this.repository.create(db, {
          tenantId: scope.tenantId,
          exerciseId,
          kind: 'YOUTUBE',
          status: 'READY',
          position: nextPosition(await this.repository.maxPosition(db, exerciseId, scope.tenantId)),
          youtubeId,
          bytes: 0,
          caption: input.caption ?? null,
          createdById: scope.actorId,
          processedAt: this.clock.now(),
        });
        await this.recordAudit(db, scope, 'youtube', created.id);
        return created;
      });
      exerciseMediaMetrics.upload({ owner: scope.owner, outcome: 'completed', kind: 'YOUTUBE' });
      return this.toDto(row);
    });
  }

  /** `GET .../media`: the items of the owner and of the platform with their status, and RN38 `visibleOwner`. */
  list(scope: MediaOwnerScope, exerciseId: string): Promise<ExerciseMediaListResponse> {
    return scope.transaction(async (db) => {
      await this.requireTargetExercise(db, scope, exerciseId);
      return this.listIn(db, scope, exerciseId);
    });
  }

  /** `PUT .../media/order`: the ids are exactly the items of the owner; positions 0..n-1 in one transaction. */
  reorder(
    scope: MediaOwnerScope,
    exerciseId: string,
    ids: readonly string[],
  ): Promise<ExerciseMediaListResponse> {
    return scope.transaction(async (db) => {
      await this.repository.lockOwner(db, scope.tenantId);
      await this.requireTargetExercise(db, scope, exerciseId);
      assertOrderMatches(ids, await this.repository.ownedIds(db, exerciseId, scope.tenantId));
      await this.repository.setPositions(db, scope.tenantId, ids);
      await this.recordAudit(db, scope, 'reorder', exerciseId);
      return this.listIn(db, scope, exerciseId);
    });
  }

  /**
   * `DELETE .../media/:mediaId`: soft delete (RN41). The worker purges the public objects after the
   * retention. R-S1: an item that never became READY has no public objects for offline devices, so the
   * API deletes its raw original at once, after the commit (see `deleteRawOriginal`).
   */
  async remove(scope: MediaOwnerScope, exerciseId: string, mediaId: string): Promise<void> {
    const row = await scope.transaction(async (db) => {
      const owned = await this.requireOwned(db, scope, exerciseId, mediaId);
      await this.repository.softDelete(db, mediaId, this.clock.now());
      await this.recordAudit(db, scope, 'delete', mediaId);
      return owned;
    });
    if (row.status !== 'READY' && row.rawKey)
      await this.deleteRawOriginal(scope, row.id, row.rawKey);
  }

  /** `GET /v1/tenant/storage`: the bytes in use and the limit of the plan (section 15.3). */
  async storageUsage(scope: MediaOwnerScope): Promise<TenantStorageUsage> {
    const tenantId = scope.tenantId;
    if (tenantId === null) throw new ForbiddenError('The platform media has no storage quota');
    const quota = await scope.transaction((db) => this.quotaIn(db, tenantId));
    return { usedBytes: quota.usedBytes, limitBytes: quota.limitBytes, plan: quota.plan };
  }

  // ---------------------------------------------------------------------------

  /** The common checks of a new item, under the lock of the owner: the target exercise and RN36. */
  private async prepareNewItem(
    db: TenantTx,
    scope: MediaOwnerScope,
    exerciseId: string,
  ): Promise<void> {
    await this.repository.lockOwner(db, scope.tenantId);
    await this.requireTargetExercise(db, scope, exerciseId);
    assertMediaSlotFree(await this.repository.countActive(db, exerciseId, scope.tenantId));
  }

  private async requireTargetExercise(
    db: TenantTx,
    scope: MediaOwnerScope,
    exerciseId: string,
  ): Promise<void> {
    const exercise = await this.repository.findTargetExercise(db, exerciseId, scope.tenantId);
    if (!exercise || !ExerciseMediaPolicy.canTarget(scope, exercise)) {
      throw new NotFoundError('Exercise not found');
    }
  }

  private async requireOwned(
    db: TenantTx,
    scope: MediaOwnerScope,
    exerciseId: string,
    mediaId: string,
  ): Promise<ExerciseMediaRow> {
    const row = await this.repository.findById(db, mediaId);
    ExerciseMediaPolicy.assertWritable(scope, exerciseId, row);
    return row;
  }

  private async quotaIn(db: TenantTx, tenantId: string): Promise<StorageQuota> {
    const plan = await this.repository.planOf(db, tenantId);
    if (!plan) throw new NotFoundError('Tenant not found');
    return quotaOf(plan, await this.repository.usedBytes(db, tenantId));
  }

  private async listIn(
    db: TenantTx,
    scope: MediaOwnerScope,
    exerciseId: string,
  ): Promise<ExerciseMediaListResponse> {
    const rows = await this.repository.listVisible(db, exerciseId, scope.tenantId);
    return toListResponse(splitByOwner(this.reader.toDtos(rows)));
  }

  /** A stored file that breaks the declared size or RN40: the item becomes FAILED and the call answers 400. */
  private async refuseStoredFile(
    scope: MediaOwnerScope,
    row: ExerciseMediaRow,
    refusal: 'TOO_LARGE' | 'EMPTY',
  ): Promise<never> {
    const reason = refusal === 'TOO_LARGE' ? 'TOO_LARGE' : 'CORRUPT_FILE';
    await scope.transaction((db) =>
      this.repository.markFailed(db, row.id, reason, this.clock.now()),
    );
    throw new DomainError(
      'VALIDATION_FAILED',
      400,
      'The stored file does not match the declared size',
      {
        reason,
        errors: [
          {
            path: 'sizeBytes',
            message:
              refusal === 'TOO_LARGE'
                ? 'The file is larger than the declared size or the limit'
                : 'The file is empty',
          },
        ],
      },
    );
  }

  private async sendToProcessing(scope: MediaOwnerScope, row: ExerciseMediaRow): Promise<void> {
    try {
      const inserted = await this.queue.enqueue({ mediaId: row.id, tenantId: row.tenantId });
      if (inserted) {
        exerciseMediaMetrics.upload({ owner: scope.owner, outcome: 'completed', kind: row.kind });
      }
      this.logger.info(
        { owner: scope.owner, tenantId: row.tenantId, mediaId: row.id, inserted },
        'exercise media sent to processing',
      );
    } catch (error) {
      // Graceful degradation: the item stays PENDING; a new confirm (or the worker sweep) sends it again.
      exerciseMediaMetrics.enqueueFailure(scope.owner);
      this.logger.error(
        { owner: scope.owner, mediaId: row.id, ...errorSummary(error) },
        'exercise media could not be sent to processing',
      );
    }
  }

  /**
   * R-S1, best effort: deletes the raw original of a deleted item, then clears `rawKey`. When the storage
   * fails, the row keeps the key: the call still answers 204 (the soft delete is committed), the error
   * goes to the log and to a metric, and the worker sweep deletes the object later.
   */
  private async deleteRawOriginal(
    scope: MediaOwnerScope,
    mediaId: string,
    rawKey: string,
  ): Promise<void> {
    try {
      await this.storage.deleteObject(rawKey, 'raw');
      await scope.transaction((db) => this.repository.clearRawKey(db, mediaId, rawKey));
    } catch (error) {
      exerciseMediaMetrics.rawDeleteFailure(scope.owner);
      this.logger.error(
        { owner: scope.owner, tenantId: scope.tenantId, mediaId, ...errorSummary(error) },
        'exercise media: the raw original of a deleted item could not be deleted',
      );
    }
  }

  private toDto(row: ExerciseMediaRow): ExerciseMedia {
    return this.reader.toDtos([row])[0]!;
  }

  private async recordAudit(
    db: TenantTx,
    scope: MediaOwnerScope,
    verb: AuditVerb,
    targetId: string,
  ): Promise<void> {
    const prefix = scope.owner === 'PLATFORM' ? 'admin.exercise-media' : 'exercise-media';
    await this.audit.record(
      {
        tenantId: scope.tenantId,
        actorType: 'USER',
        actorId: scope.actorId,
        action: `${prefix}.${verb}`,
        targetId,
      },
      db,
    );
  }

  /** Counts a refusal by its error code (no personal data), then throws the error again. */
  private async withRefusalMetric<T>(
    scope: MediaOwnerScope,
    kind: MediaKind,
    work: () => Promise<T>,
  ): Promise<T> {
    try {
      return await work();
    } catch (error) {
      if (error instanceof DomainError) {
        exerciseMediaMetrics.upload({
          owner: scope.owner,
          outcome: 'refused',
          kind,
          reason: reasonOf(error),
        });
      }
      throw error;
    }
  }
}
