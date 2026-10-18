import { randomUUID } from 'node:crypto';
import {
  MAX_MEDIA_PER_EXERCISE,
  MEDIA_LIMITS,
  REPDB_ATTRIBUTION,
  REPDB_COMMIT,
  REPDB_LICENSE,
  REPDB_SOURCE,
  parseRepdbDataset,
  repdbImagesOf,
} from '@personallife/contracts';
import type { RawRepdbExercise, RepdbImage } from '@personallife/contracts';
import type { PrismaClient } from '../../generated/prisma/client';
import { lockMediaOwner } from '../../exercise-media/media-owner-lock';
import { rawMediaKey } from '../../media/media-keys';
import type { ObjectStoragePort } from '../../media/object-storage.port';
import type { MediaJobSender } from './media-job-sender';
import { verifyRepdbLicense } from './repdb-license';
import type { LicenseCheck } from './repdb-license';
import { RepdbFetchError } from './repdb-snapshot';
import type { RepdbSnapshot } from './repdb-snapshot';

/**
 * Image import of the RepDB library (section 15.2.1, steps 1 to 3). For each platform exercise with
 * `source = REPDB_SOURCE`, it puts the original WebP into the raw bucket and creates the platform
 * `ExerciseMedia` rows (PENDING). Then it sends `media.process` for each PENDING RepDB item; the media
 * worker makes the public variants. The text import (`prisma/seeds/exercises-repdb.ts`) must run first.
 *
 * Idempotency: a position that already has a RepDB row (also a soft-deleted one, so that a removal by the
 * admin stays) is skipped. An exercise that has active platform media from a different source is skipped,
 * because the admin chose its media. The row write holds the advisory lock of the platform media list,
 * the same lock as the admin media routes (R-A8), so two imports, or an import and an admin upload, do
 * not write one list at the same time.
 */

export interface ImportLogger {
  info(data: Record<string, unknown>, message: string): void;
  warn(data: Record<string, unknown>, message: string): void;
  error(data: Record<string, unknown>, message: string): void;
}

export type RepdbMediaDb = Pick<PrismaClient, 'exercise' | 'exerciseMedia' | '$transaction'>;

export interface RepdbMediaImportDeps {
  /** The admin connection (BYPASSRLS): the rows have `tenantId` null. */
  db: RepdbMediaDb;
  storage: Pick<ObjectStoragePort, 'putObject' | 'deleteObject'>;
  snapshot: Pick<RepdbSnapshot, 'read'>;
  /** Null: send no job, and the worker sweep processes the PENDING items. */
  jobs: MediaJobSender | null;
  logger: ImportLogger;
  /** Exercises processed at the same time (downloads and uploads). Default: 4. */
  concurrency?: number;
  newId?: () => string;
}

export interface RepdbMediaFailure {
  sourceId: string;
  path: string | null;
  /** The HTTP status of a failed download, else null. */
  status: number | null;
  reason: string;
}

export interface RepdbMediaReport {
  license: LicenseCheck;
  /** Platform exercises with `source = REPDB_SOURCE` in the database. */
  exercises: number;
  /** Media rows that this run created. */
  created: number;
  /** Positions that already had a RepDB row. */
  skipped: number;
  /** Exercises with active platform media from a different source. */
  skippedOtherMedia: number;
  /** Exercises of the database that the RepDB file does not have. */
  notInDataset: number;
  withoutImages: number;
  invalidPaths: number;
  /** Section 15.2.1, term 6. */
  premiumSkipped: number;
  /** Exercises with a failure. The import continued with the next exercise. */
  failedExercises: number;
  failures: RepdbMediaFailure[];
  enqueued: number;
  alreadyQueued: number;
  /** PENDING items without a new job: the worker sweep processes them. */
  leftForSweep: number;
  /** R-A6: the read of the PENDING items failed, so no job was sent; the worker sweep processes them. */
  enqueueFailed: boolean;
}

const WEBP_CONTENT_TYPE = 'image/webp';
const DEFAULT_CONCURRENCY = 4;

/** True when the bytes start with the RIFF header of a WebP file. */
export function isWebp(bytes: Buffer): boolean {
  return (
    bytes.length >= 12 &&
    bytes.toString('ascii', 0, 4) === 'RIFF' &&
    bytes.toString('ascii', 8, 12) === 'WEBP'
  );
}

interface ExistingMedia {
  repdbPositions: Set<number>;
  otherActive: number;
}

interface PreparedImage {
  image: RepdbImage;
  mediaId: string;
  rawKey: string;
  bytes: Buffer;
}

/**
 * Runs `fn` for each item with a maximum of `limit` calls at the same time. R-A6: an error of one item
 * goes to `onError` and the worker continues with the next item; the pool returns only after all the
 * workers ended (`Promise.allSettled`), so the caller never closes a connection under a running worker.
 */
export async function runPool<T>(
  items: T[],
  limit: number,
  fn: (item: T) => Promise<void>,
  onError: (item: T, error: unknown) => void,
): Promise<void> {
  let next = 0;
  const worker = async (): Promise<void> => {
    while (next < items.length) {
      const item = items[next]!;
      next += 1;
      try {
        await fn(item);
      } catch (error) {
        onError(item, error);
      }
    }
  };
  await Promise.allSettled(
    Array.from({ length: Math.max(1, Math.min(limit, items.length)) }, worker),
  );
}

/** A short reason for the report: the error name only (no message, no path of the host). */
function reasonOf(prefix: string, error: unknown): string {
  return `${prefix}: ${error instanceof Error ? error.name : typeof error}`;
}

function summarize(
  rows: { exerciseId: string; position: number; source: string | null; deletedAt: Date | null }[],
): Map<string, ExistingMedia> {
  const out = new Map<string, ExistingMedia>();
  for (const row of rows) {
    const entry = out.get(row.exerciseId) ?? { repdbPositions: new Set<number>(), otherActive: 0 };
    if (row.source === REPDB_SOURCE) entry.repdbPositions.add(row.position);
    else if (row.deletedAt === null) entry.otherActive += 1;
    out.set(row.exerciseId, entry);
  }
  return out;
}

const PLATFORM_MEDIA_SELECT = {
  exerciseId: true,
  position: true,
  source: true,
  deletedAt: true,
} as const;

export class RepdbMediaImporter {
  private readonly report: RepdbMediaReport;
  private readonly newId: () => string;

  constructor(
    private readonly deps: RepdbMediaImportDeps,
    license: LicenseCheck,
  ) {
    this.newId = deps.newId ?? randomUUID;
    this.report = {
      license,
      exercises: 0,
      created: 0,
      skipped: 0,
      skippedOtherMedia: 0,
      notInDataset: 0,
      withoutImages: 0,
      invalidPaths: 0,
      premiumSkipped: 0,
      failedExercises: 0,
      failures: [],
      enqueued: 0,
      alreadyQueued: 0,
      leftForSweep: 0,
      enqueueFailed: false,
    };
  }

  async run(rows: RawRepdbExercise[]): Promise<RepdbMediaReport> {
    const byId = new Map<string, RawRepdbExercise>();
    for (const row of rows) if (typeof row.id === 'string') byId.set(row.id, row);
    const exercises = await this.deps.db.exercise.findMany({
      where: { tenantId: null, source: REPDB_SOURCE },
      select: { id: true, sourceId: true },
      orderBy: { sourceId: 'asc' },
    });
    this.report.exercises = exercises.length;
    const existing = summarize(
      await this.deps.db.exerciseMedia.findMany({
        where: { tenantId: null, exerciseId: { in: exercises.map((exercise) => exercise.id) } },
        select: PLATFORM_MEDIA_SELECT,
      }),
    );
    await runPool(
      exercises,
      this.deps.concurrency ?? DEFAULT_CONCURRENCY,
      (exercise) =>
        this.importExercise(exercise.id, exercise.sourceId ?? '', byId, existing.get(exercise.id)),
      (exercise, error) =>
        this.fail(
          {
            sourceId: exercise.sourceId ?? '',
            path: null,
            status: null,
            reason: reasonOf('unexpected error', error),
          },
          error,
        ),
    );
    await this.enqueuePending();
    this.deps.logger.info(
      { ...this.report, failures: this.report.failures.length },
      'repdb media: import finished',
    );
    return this.report;
  }

  private fail(failure: RepdbMediaFailure, error?: unknown): void {
    this.report.failedExercises += 1;
    this.report.failures.push(failure);
    this.deps.logger.warn({ ...failure, err: error }, 'repdb media: exercise failed');
  }

  private async importExercise(
    exerciseId: string,
    sourceId: string,
    byId: Map<string, RawRepdbExercise>,
    existing: ExistingMedia | undefined,
  ): Promise<void> {
    const raw = byId.get(sourceId);
    if (!raw) {
      this.report.notInDataset += 1;
      this.deps.logger.warn({ sourceId }, 'repdb media: exercise not in the RepDB file');
      return;
    }
    const { images, invalid, premium } = repdbImagesOf(raw);
    this.report.premiumSkipped += premium.length;
    if (invalid.length > 0) {
      this.report.invalidPaths += invalid.length;
      this.deps.logger.warn({ sourceId, invalid }, 'repdb media: image path refused');
    }
    if (images.length === 0) {
      this.report.withoutImages += 1;
      return;
    }
    if (existing && existing.otherActive > 0) {
      this.report.skippedOtherMedia += 1;
      return;
    }
    const missing = images.filter((image) => !existing?.repdbPositions.has(image.position));
    this.report.skipped += images.length - missing.length;
    if (missing.length === 0) return;
    const prepared = await this.download(sourceId, missing);
    if (!prepared) return;
    const written: PreparedImage[] = [];
    try {
      if (!(await this.putOriginals(sourceId, prepared, written))) return;
      await this.createRows(exerciseId, prepared);
    } catch (error) {
      // R-A6: no raw object without a row.
      this.fail(
        { sourceId, path: null, status: null, reason: reasonOf('database write failed', error) },
        error,
      );
      await this.deleteOriginals(written);
    }
  }

  /** Downloads and checks all the missing images of one exercise. Null after a failure. */
  private async download(sourceId: string, images: RepdbImage[]): Promise<PreparedImage[] | null> {
    const prepared: PreparedImage[] = [];
    for (const image of images) {
      let bytes: Buffer;
      try {
        bytes = await this.deps.snapshot.read(image.path);
      } catch (error) {
        // R-A6: any read error (also one that the snapshot does not wrap) fails this exercise only.
        const known = error instanceof RepdbFetchError;
        this.fail(
          {
            sourceId,
            path: image.path,
            status: known ? error.status : null,
            reason: known ? error.message : reasonOf('read failed', error),
          },
          error,
        );
        return null;
      }
      if (bytes.length > MEDIA_LIMITS.image.maxBytes || !isWebp(bytes)) {
        this.fail({ sourceId, path: image.path, status: null, reason: 'not a WebP image' });
        return null;
      }
      const mediaId = this.newId();
      prepared.push({
        image,
        mediaId,
        rawKey: rawMediaKey(null, mediaId, WEBP_CONTENT_TYPE),
        bytes,
      });
    }
    return prepared;
  }

  /** Writes the originals and adds each written item to `written` (the caller deletes them on a failure). */
  private async putOriginals(
    sourceId: string,
    prepared: PreparedImage[],
    written: PreparedImage[],
  ): Promise<boolean> {
    for (const item of prepared) {
      try {
        await this.deps.storage.putObject({
          bucket: 'raw',
          key: item.rawKey,
          body: item.bytes,
          contentType: WEBP_CONTENT_TYPE,
        });
        written.push(item);
      } catch (error) {
        this.fail(
          { sourceId, path: item.image.path, status: null, reason: 'raw bucket write failed' },
          error,
        );
        await this.deleteOriginals(written);
        written.length = 0;
        return false;
      }
    }
    return true;
  }

  /** Deletes the originals that no row uses. A failure is logged: the raw retention removes them later. */
  private async deleteOriginals(items: PreparedImage[]): Promise<void> {
    for (const item of items) {
      try {
        await this.deps.storage.deleteObject(item.rawKey, 'raw');
      } catch (error) {
        this.deps.logger.error(
          { rawKey: item.rawKey, err: error },
          'repdb media: could not delete an unused original',
        );
      }
    }
  }

  /**
   * Creates the rows of the written originals. A database error goes to the caller, which counts the
   * exercise and deletes the originals.
   */
  private async createRows(exerciseId: string, prepared: PreparedImage[]): Promise<void> {
    const created = await this.deps.db.$transaction(async (tx) => {
      // Atomic claim (CLAUDE.md 1.D) with the lock of the platform media list (R-A8): a second import
      // and the admin media routes wait here, then see the committed rows.
      await lockMediaOwner(tx, null);
      const current = summarize(
        await tx.exerciseMedia.findMany({
          where: { tenantId: null, exerciseId },
          select: PLATFORM_MEDIA_SELECT,
        }),
      ).get(exerciseId);
      if (current && current.otherActive > 0) return [];
      const toCreate = prepared
        .filter((item) => !current?.repdbPositions.has(item.image.position))
        .slice(0, MAX_MEDIA_PER_EXERCISE);
      await tx.exerciseMedia.createMany({
        data: toCreate.map((item) => ({
          id: item.mediaId,
          tenantId: null,
          exerciseId,
          kind: 'IMAGE' as const,
          status: 'PENDING' as const,
          position: item.image.position,
          rawKey: item.rawKey,
          caption: item.image.caption,
          source: REPDB_SOURCE,
          license: REPDB_LICENSE,
          attribution: REPDB_ATTRIBUTION,
          sourceCommit: REPDB_COMMIT,
          createdById: null,
        })),
      });
      return toCreate;
    });
    this.report.created += created.length;
    const unused = prepared.filter((item) => !created.includes(item));
    this.report.skipped += unused.length;
    await this.deleteOriginals(unused);
  }

  /** Sends `media.process` for each PENDING RepDB item. The job id makes a second send a no-op. */
  private async enqueuePending(): Promise<void> {
    let pending: { id: string }[];
    try {
      pending = await this.deps.db.exerciseMedia.findMany({
        where: { tenantId: null, source: REPDB_SOURCE, status: 'PENDING', deletedAt: null },
        select: { id: true },
        orderBy: { id: 'asc' },
      });
    } catch (error) {
      // R-A6: the rows are written; the worker sweep sends them. The run still gives the report.
      this.report.enqueueFailed = true;
      this.deps.logger.error(
        { err: error },
        'repdb media: the PENDING items could not be sent, the worker sweep processes them',
      );
      return;
    }
    const jobs = this.deps.jobs;
    if (!jobs || !(await jobs.queueExists())) {
      this.report.leftForSweep = pending.length;
      if (pending.length > 0) {
        this.deps.logger.warn(
          { pending: pending.length, reason: jobs ? 'queue media.process not found' : 'disabled' },
          'repdb media: no job sent, the worker sweep processes the PENDING items',
        );
      }
      return;
    }
    for (const item of pending) {
      try {
        if (await jobs.send(item.id)) this.report.enqueued += 1;
        else this.report.alreadyQueued += 1;
      } catch (error) {
        this.report.leftForSweep += 1;
        this.deps.logger.error({ mediaId: item.id, err: error }, 'repdb media: job send failed');
      }
    }
  }
}

/**
 * Checks the license (step 1), reads the RepDB file, and imports the images. Throws `RepdbLicenseError`
 * before any write when the license check fails.
 */
export async function importRepdbMedia(deps: RepdbMediaImportDeps): Promise<RepdbMediaReport> {
  const license = await verifyRepdbLicense(deps.snapshot);
  deps.logger.info({ ...license }, 'repdb media: license checked');
  const rows = parseRepdbDataset(
    JSON.parse((await deps.snapshot.read('exercises.json')).toString('utf8')) as unknown,
  );
  return new RepdbMediaImporter(deps, license).run(rows);
}
