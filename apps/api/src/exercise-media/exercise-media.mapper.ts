import {
  StoredMediaVariants,
  resolveExerciseMediaWithOwner,
  toMediaFailReason,
  toPublicVariants,
  toResolvedExerciseMedia,
} from '@personallife/contracts';
import type {
  ExerciseMedia,
  ExerciseMediaListResponse,
  ExerciseMediaVariants,
  ResolvedExerciseMedia,
} from '@personallife/contracts';
import type { ExerciseMedia as ExerciseMediaRow } from '../generated/prisma/client';

/** Gives the stable public URL of a key of the public bucket. Throws on a key with an invalid shape. */
export type PublicUrlOf = (key: string) => string;

/**
 * The public variants of a READY item, or null. Null also when the stored JSON is not valid
 * `StoredMediaVariants` or when a key does not have the shape of the public bucket: the caller treats
 * such an item as not usable (see `isUsable`).
 */
export function publicVariantsOf(
  stored: unknown,
  urlOf: PublicUrlOf,
): ExerciseMediaVariants | null {
  if (stored === null || stored === undefined) return null;
  const parsed = StoredMediaVariants.safeParse(stored);
  if (!parsed.success) return null;
  try {
    return toPublicVariants(parsed.data, urlOf);
  } catch {
    // `publicMediaUrl` refuses a key that is not `ex/{sha256}/{variant}.{ext}`. The caller logs it.
    return null;
  }
}

/** The read DTO of one row. `variants` is set only for READY items. */
export function toExerciseMediaDto(row: ExerciseMediaRow, urlOf: PublicUrlOf): ExerciseMedia {
  return {
    id: row.id,
    exerciseId: row.exerciseId,
    owner: row.tenantId === null ? 'PLATFORM' : 'TENANT',
    tenantId: row.tenantId,
    kind: row.kind,
    status: row.status,
    position: row.position,
    variants: row.status === 'READY' ? publicVariantsOf(row.variants, urlOf) : null,
    durationSec: row.durationSec,
    youtubeId: row.youtubeId,
    caption: row.caption,
    source: row.source,
    license: row.license,
    attribution: row.attribution,
    failReason: toMediaFailReason(row.failReason),
    createdAt: row.createdAt.toISOString(),
  };
}

/**
 * True when the client page can show the item: a YOUTUBE item needs its id; an IMAGE or VIDEO item needs
 * valid variants. A READY item with broken variants is a data error of the worker.
 */
export function isUsable(item: ExerciseMedia): boolean {
  if (item.status !== 'READY') return false;
  return item.kind === 'YOUTUBE' ? item.youtubeId !== null : item.variants !== null;
}

/** True when the row is READY but its variants are not valid (a data error to log). */
export function hasBrokenVariants(item: ExerciseMedia): boolean {
  return item.status === 'READY' && item.kind !== 'YOUTUBE' && item.variants === null;
}

/** The two owner lists of one exercise, in display order. */
export interface OwnerLists {
  tenant: ExerciseMedia[];
  platform: ExerciseMedia[];
}

function byPosition(a: ExerciseMedia, b: ExerciseMedia): number {
  return a.position - b.position || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);
}

/** Splits the DTOs by owner (`tenantId` null = platform) and sorts each list by position. */
export function splitByOwner(items: readonly ExerciseMedia[]): OwnerLists {
  const tenant = items.filter((item) => item.tenantId !== null).sort(byPosition);
  const platform = items.filter((item) => item.tenantId === null).sort(byPosition);
  return { tenant, platform };
}

/** `GET .../media`: the two lists with their status, and the owner of the list that the client sees (RN38). */
export function toListResponse(lists: OwnerLists): ExerciseMediaListResponse {
  const visible = resolveExerciseMediaWithOwner(
    lists.tenant.filter(isUsable),
    lists.platform.filter(isUsable),
  );
  return { tenant: lists.tenant, platform: lists.platform, visibleOwner: visible.owner };
}

/**
 * RN38 for the client page: the tenant list when it has a usable READY item, else the platform list,
 * never mixed; sorted; a maximum of 6. The rule itself is `resolveExerciseMediaWithOwner` of contracts.
 */
export function resolveForClient(lists: OwnerLists): ResolvedExerciseMedia[] {
  return resolveExerciseMediaWithOwner(
    lists.tenant.filter(isUsable),
    lists.platform.filter(isUsable),
  ).items.map(toResolvedExerciseMedia);
}
