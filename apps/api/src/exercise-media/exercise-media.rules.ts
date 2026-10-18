import {
  MAX_MEDIA_PER_EXERCISE,
  STORAGE_QUOTA_BYTES_BY_PLAN,
  maxBytesOfContentType,
} from '@personallife/contracts';
import type { ExerciseMediaContentType, Plan } from '@personallife/contracts';
import { DomainError, ValidationError } from '../common/errors/domain-error';

/**
 * Pure rules of the exercise media (RN36, RN40, section 15.3). The service calls them inside the
 * transaction that holds the lock of the owner, so two parallel requests cannot both pass a check.
 *
 * Status codes (consistent with `PLAN_LIMIT_REACHED`, which is 409):
 * - `MEDIA_LIMIT_REACHED`: 409. The state of the exercise blocks the request; remove an item first.
 * - `STORAGE_QUOTA_EXCEEDED`: 409. The state of the tenant blocks the request; nothing is deleted.
 */

/** RN36: throws `MEDIA_LIMIT_REACHED` (409) when the owner already has the maximum number of items. */
export function assertMediaSlotFree(activeCount: number): void {
  if (activeCount >= MAX_MEDIA_PER_EXERCISE) {
    throw new DomainError(
      'MEDIA_LIMIT_REACHED',
      409,
      `The exercise already has ${MAX_MEDIA_PER_EXERCISE} media items. Remove an item first.`,
      { limit: MAX_MEDIA_PER_EXERCISE },
    );
  }
}

/**
 * R-S3: throws `MEDIA_LIMIT_REACHED` (409) with `reason: IN_FLIGHT` when the tenant already has `limit`
 * items in PENDING or PROCESSING. The web shows the same refusal as RN36; the reason tells them apart.
 */
export function assertInFlightFree(inFlightCount: number, limit: number): void {
  if (inFlightCount >= limit) {
    throw new DomainError(
      'MEDIA_LIMIT_REACHED',
      409,
      `The account already has ${limit} media items in processing. Wait for the processing to end.`,
      { reason: 'IN_FLIGHT', limit },
    );
  }
}

/** RN40: throws `VALIDATION_FAILED` (400) when the size is not between 1 byte and the limit of the type. */
export function assertFileSize(contentType: ExerciseMediaContentType, sizeBytes: number): void {
  const max = maxBytesOfContentType(contentType);
  if (!Number.isInteger(sizeBytes) || sizeBytes < 1 || sizeBytes > max) {
    throw new ValidationError(`A file of type ${contentType} must be ${max} bytes or less`, [
      { path: 'sizeBytes', message: `Must be between 1 and ${max}` },
    ]);
  }
}

export interface StorageQuota {
  plan: Plan;
  usedBytes: number;
  limitBytes: number;
}

/** Section 15.3: the storage limit of the plan. */
export function quotaOf(plan: Plan, usedBytes: number): StorageQuota {
  return { plan, usedBytes, limitBytes: STORAGE_QUOTA_BYTES_BY_PLAN[plan] };
}

/** True when a new file of `sizeBytes` fits in the free storage of the plan. */
export function fitsInQuota(quota: StorageQuota, sizeBytes: number): boolean {
  return quota.usedBytes + sizeBytes <= quota.limitBytes;
}

/**
 * Section 15.3: throws `STORAGE_QUOTA_EXCEEDED` (409) when the file does not fit. The refusal deletes
 * nothing; the trainer removes media or changes the plan.
 */
export function assertQuota(quota: StorageQuota, sizeBytes: number): void {
  if (fitsInQuota(quota, sizeBytes)) return;
  throw new DomainError(
    'STORAGE_QUOTA_EXCEEDED',
    409,
    'The file is larger than the free storage of the plan. Remove media or change the plan.',
    { plan: quota.plan, limitBytes: quota.limitBytes, usedBytes: quota.usedBytes },
  );
}

/** The position of a new item: after the last item of the owner, or 0 for the first item. */
export function nextPosition(maxPosition: number | null): number {
  return maxPosition === null ? 0 : maxPosition + 1;
}

/**
 * `PUT .../media/order`: the ids must be exactly the items of the owner that are not deleted, each one
 * time. Throws `VALIDATION_FAILED` (400) with the missing and the unknown ids.
 */
export function assertOrderMatches(ids: readonly string[], ownedIds: readonly string[]): void {
  const owned = new Set(ownedIds);
  const given = new Set(ids);
  const errors: { path: string; message: string }[] = [];
  if (given.size !== ids.length) errors.push({ path: 'ids', message: 'The ids must be unique' });
  for (const id of given) {
    if (!owned.has(id)) errors.push({ path: `ids:${id}`, message: 'Unknown media item' });
  }
  for (const id of owned) {
    if (!given.has(id)) errors.push({ path: `ids:${id}`, message: 'Missing media item' });
  }
  if (errors.length > 0)
    throw new ValidationError('The ids must be all the media items of the exercise', errors);
}

/**
 * `POST .../complete`: the size of the stored original must not be larger than the declared size or the
 * RN40 limit of the type. Returns the reason of a refusal, or null.
 */
export function uploadedSizeRefusal(
  contentType: ExerciseMediaContentType,
  declaredBytes: number,
  storedBytes: number,
): 'TOO_LARGE' | 'EMPTY' | null {
  if (storedBytes < 1) return 'EMPTY';
  if (storedBytes > declaredBytes || storedBytes > maxBytesOfContentType(contentType))
    return 'TOO_LARGE';
  return null;
}
