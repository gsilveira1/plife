import type { MediaVariantName } from '@personallife/contracts';
import { ExerciseMediaContentType, MEDIA_VARIANT_NAMES } from '@personallife/contracts';
import { MEDIA_UPLOAD_GRACE_MINUTES } from '../../config/app-config';
import type { Prisma } from '../../generated/prisma/client';
import { parseRawMediaKey, publicMediaKey, rawMediaKey } from '../media-keys';
import { PROCESSABLE_KINDS, staleBefore } from './media-claim';

const MINUTE_MS = 60_000;
const DAY_MS = 24 * 60 * MINUTE_MS;

/** Section 15.7: an item that waits more than 15 minutes is stuck (alert). */
export const STUCK_ALERT_MINUTES = 15;

export interface PendingSweepOptions {
  now: Date;
  /** R-A3: a PENDING item created before this time with no raw object has no upload. */
  uploadMissingBefore: Date;
  /** `MEDIA_PENDING_SWEEP_AFTER_MINUTES`: the upload of a PENDING item had this time to end. */
  pendingAfterMinutes: number;
  /** `MEDIA_PROCESSING_STALE_MINUTES`: the claim of a PROCESSING item is stale after this time. */
  staleMinutes: number;
}

/**
 * `media.sweep-pending`: the items that need a (new) `media.process` job, or a check of the upload:
 * - PENDING with a raw key, older than the upload time (for example the rows of the RepDB import);
 * - PENDING with a raw key, older than the signed URL time plus a grace (R-A3): the sweep checks that
 *   the raw object exists, and an item with no object becomes FAILED (`UPLOAD_MISSING`);
 * - PROCESSING with a stale claim (the worker stopped during the job).
 * The queue policy `exclusive` skips an item that still has a live job.
 */
export function pendingSweepWhere(options: PendingSweepOptions): Prisma.ExerciseMediaWhereInput {
  return {
    deletedAt: null,
    rawKey: { not: null },
    kind: { in: [...PROCESSABLE_KINDS] },
    OR: [
      {
        status: 'PENDING',
        createdAt: { lt: pendingBefore(options) },
      },
      { status: 'PENDING', createdAt: { lt: options.uploadMissingBefore } },
      { status: 'PROCESSING', updatedAt: { lt: staleBefore(options.now, options.staleMinutes) } },
    ],
  };
}

/** A PENDING item created before this time gets a `media.process` job from the sweep. */
export function pendingBefore(
  options: Pick<PendingSweepOptions, 'now' | 'pendingAfterMinutes'>,
): Date {
  return new Date(options.now.getTime() - options.pendingAfterMinutes * MINUTE_MS);
}

/**
 * The stuck items of the alert (section 15.7): PROCESSING for more than 15 minutes, or PENDING for more
 * than 15 minutes after the sweep could send them.
 */
export function stuckWhere(options: PendingSweepOptions): Prisma.ExerciseMediaWhereInput {
  const pendingLimit = options.pendingAfterMinutes + STUCK_ALERT_MINUTES;
  return {
    deletedAt: null,
    kind: { in: [...PROCESSABLE_KINDS] },
    OR: [
      { status: 'PROCESSING', updatedAt: { lt: staleBefore(options.now, STUCK_ALERT_MINUTES) } },
      {
        status: 'PENDING',
        rawKey: { not: null },
        createdAt: { lt: new Date(options.now.getTime() - pendingLimit * MINUTE_MS) },
      },
    ],
  };
}

/**
 * R-S1: a signed PUT can start until `MEDIA_SIGNED_URL_TTL_SECONDS` after the creation of the row (the API
 * signs the URL when it creates the row), and a slow upload that started in time can end later. After the
 * TTL plus this margin, no PUT can write the raw object of the row again.
 */
export const LATE_UPLOAD_MARGIN_MINUTES = 60;

/**
 * R-A3: a PENDING item with no raw object this time after the end of its signed URL has no upload. It
 * becomes FAILED (`UPLOAD_MISSING`), so it holds no quota and no slot. The configuration owns the value,
 * because its check of `MEDIA_PENDING_SWEEP_AFTER_MINUTES` uses it too.
 */
export const UPLOAD_GRACE_MINUTES = MEDIA_UPLOAD_GRACE_MINUTES;

/** The rows created before this time can get no more PUT of their raw object (R-S1). */
export function lateUploadBefore(now: Date, signedUrlTtlSeconds: number): Date {
  return new Date(
    now.getTime() - signedUrlTtlSeconds * 1000 - LATE_UPLOAD_MARGIN_MINUTES * MINUTE_MS,
  );
}

/** A PENDING row created before this time with no raw object has no upload (R-A3). */
export function uploadMissingBefore(now: Date, signedUrlTtlSeconds: number): Date {
  return new Date(now.getTime() - signedUrlTtlSeconds * 1000 - UPLOAD_GRACE_MINUTES * MINUTE_MS);
}

/**
 * The raw key of the row when it names an object of this row (the key shape, the item id, and the
 * tenant agree), else null. A delete uses only this key, so a wrong `rawKey` never deletes the object of
 * a different item.
 */
export function ownedRawKey(row: {
  id: string;
  tenantId: string | null;
  rawKey: string | null;
}): string | null {
  if (!row.rawKey) return null;
  const parsed = parseRawMediaKey(row.rawKey);
  if (!parsed || parsed.mediaId !== row.id || parsed.tenantId !== row.tenantId) return null;
  return row.rawKey;
}

/**
 * All the raw keys that the object of a row can have: the stored key (when it is a key of this row) and
 * the key of each accepted content type. The API builds the key from fixed values (owner, item id, and
 * type), so a late signed PUT can make the object again after the API deleted it and cleared `rawKey`.
 * A delete of a missing key is a no-op, so the purge deletes all the candidates.
 */
export function rawKeyCandidates(row: {
  id: string;
  tenantId: string | null;
  rawKey: string | null;
}): string[] {
  const keys = new Set<string>();
  const stored = ownedRawKey(row);
  if (stored) keys.add(stored);
  for (const contentType of ExerciseMediaContentType.options) {
    keys.add(rawMediaKey(row.tenantId, row.id, contentType));
  }
  return [...keys].sort();
}

/** The time before which a date is older than `days`. */
export function cutoffOf(now: Date, days: number): Date {
  return new Date(now.getTime() - days * DAY_MS);
}

/** The options of the purge rules. */
export interface PurgeOptions {
  now: Date;
  /** `MEDIA_RAW_RETENTION_DAYS` or `MEDIA_DELETED_RETENTION_DAYS`. */
  retentionDays: number;
  /** `MEDIA_SIGNED_URL_TTL_SECONDS`: the rows created before the TTL plus a margin get no more PUT. */
  signedUrlTtlSeconds: number;
  /** `MEDIA_PROCESSING_STALE_MINUTES`: a PROCESSING claim older than this has no live run. */
  staleMinutes: number;
}

/**
 * `media.purge-raw`: the raw originals to delete:
 * - the items processed `MEDIA_RAW_RETENTION_DAYS` ago or before;
 * - R-S1: the soft-deleted items and the FAILED items, when no signed PUT can write the object again.
 *   They never become public, so the raw original has no use. The purge deletes the key also when the
 *   object is not there (no error), so it also removes the object of a late PUT after a delete.
 */
export function purgeRawWhere(options: PurgeOptions): Prisma.ExerciseMediaWhereInput {
  return {
    rawKey: { not: null },
    OR: [
      { processedAt: { lte: cutoffOf(options.now, options.retentionDays) } },
      {
        createdAt: { lt: lateUploadBefore(options.now, options.signedUrlTtlSeconds) },
        OR: [{ deletedAt: { not: null } }, { status: 'FAILED' }],
      },
    ],
  };
}

/**
 * `media.purge-deleted`: the items to hard-delete:
 * - the items soft-deleted `MEDIA_DELETED_RETENTION_DAYS` ago or before;
 * - R-S1: the soft-deleted items that never became READY (PENDING, FAILED, or PROCESSING with a stale
 *   claim: a deleted item is never claimed again), when no signed PUT can write the raw object again.
 *   No device shows them offline, so they need no retention.
 */
export function purgeDeletedWhere(options: PurgeOptions): Prisma.ExerciseMediaWhereInput {
  return {
    OR: [
      { deletedAt: { lte: cutoffOf(options.now, options.retentionDays) } },
      {
        deletedAt: { not: null },
        createdAt: { lt: lateUploadBefore(options.now, options.signedUrlTtlSeconds) },
        OR: [
          { status: { in: ['PENDING', 'FAILED'] } },
          {
            status: 'PROCESSING',
            updatedAt: { lt: staleBefore(options.now, options.staleMinutes) },
          },
        ],
      },
    ],
  };
}

/**
 * The other items (any tenant, so the admin connection runs it) that still need the public objects of
 * the hashes: an item that is not deleted, or an item that is deleted but still in its retention window
 * (offline devices can still show it). The public keys come from the content hash, so two items with
 * the same file share the objects. The items of the purge page are not users (R-A10: one grouped query
 * for all the hashes of the page).
 */
export function objectsStillUsedWhere(
  shas: string[],
  exceptIds: string[],
  cutoff: Date,
): Prisma.ExerciseMediaWhereInput {
  return {
    sha256: { in: shas },
    id: { notIn: exceptIds },
    OR: [{ deletedAt: null }, { deletedAt: { gt: cutoff } }],
  };
}

/** All the public keys that an item with this content hash can have (a delete of a missing key is a no-op). */
export function publicKeysOf(sha256: string): { variant: MediaVariantName; key: string }[] {
  return MEDIA_VARIANT_NAMES.map((variant) => ({ variant, key: publicMediaKey(sha256, variant) }));
}
