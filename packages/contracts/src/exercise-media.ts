import { z } from 'zod';
import { isoDateTime, uuid } from './common.js';
import { MediaKind, MediaStatus, Plan } from './enums.js';

/**
 * Patch 1: media of the exercises (architecture v1.3, section 15, RN36 to RN42).
 * The API, the media worker, the seeds, and the PWA share these schemas, limits, and rules.
 */

const MIB = 1024 * 1024;
const GIB = 1024 * MIB;

/** RN36: an exercise has a maximum of 6 media items for each owner (tenant or platform). */
export const MAX_MEDIA_PER_EXERCISE = 6;

/** Maximum length of the caption of one media item (for example "Posição inicial"). */
export const MEDIA_CAPTION_MAX_LENGTH = 120;

/** RN40: limits for each file. Sizes are binary units (1 MB = 1 048 576 bytes). */
export const MEDIA_LIMITS = {
  image: { maxBytes: 10 * MIB },
  video: { maxBytes: 60 * MIB, maxDurationSec: 60 },
} as const;

/**
 * Section 15.3: the storage quota of each plan. The quota counts the processed files (the variants in the
 * public bucket), not the raw originals. Binary units (1 GB = 1 073 741 824 bytes).
 */
export const STORAGE_QUOTA_BYTES_BY_PLAN: Record<Plan, number> = {
  FREE: 200 * MIB,
  START: 2 * GIB,
  PRO: 10 * GIB,
  STUDIO: 50 * GIB,
};

/** Section 15.2.1: values that the RepDB import writes on each platform exercise and media item. */
export const REPDB_SOURCE = 'repdb-free';
export const REPDB_LICENSE = 'RepDB Free Tier v1.0';
export const REPDB_ATTRIBUTION = 'Exercise data by RepDB (repdb.co)';

/** RN37: the owner of a media item. PLATFORM = `tenantId` null (admin console). TENANT = one tenant. */
export const MediaOwner = z.enum(['PLATFORM', 'TENANT']);
export type MediaOwner = z.infer<typeof MediaOwner>;

export const EXERCISE_MEDIA_IMAGE_CONTENT_TYPES = [
  'image/jpeg',
  'image/png',
  'image/webp',
  'image/gif',
] as const;
export const EXERCISE_MEDIA_VIDEO_CONTENT_TYPES = ['video/mp4', 'video/quicktime'] as const;

/** Content types that an upload of exercise media accepts (section 15.6). The worker checks the real bytes. */
export const ExerciseMediaContentType = z.enum([
  ...EXERCISE_MEDIA_IMAGE_CONTENT_TYPES,
  ...EXERCISE_MEDIA_VIDEO_CONTENT_TYPES,
]);
export type ExerciseMediaContentType = z.infer<typeof ExerciseMediaContentType>;

function isImageContentType(contentType: ExerciseMediaContentType): boolean {
  return (EXERCISE_MEDIA_IMAGE_CONTENT_TYPES as readonly string[]).includes(contentType);
}

/**
 * The kind of a new upload. The worker can change IMAGE to VIDEO when it converts an animated GIF to MP4
 * (section 15.3).
 */
export function mediaKindOfContentType(contentType: ExerciseMediaContentType): 'IMAGE' | 'VIDEO' {
  return isImageContentType(contentType) ? 'IMAGE' : 'VIDEO';
}

/** RN40: the maximum size of one file of this content type. */
export function maxBytesOfContentType(contentType: ExerciseMediaContentType): number {
  return isImageContentType(contentType)
    ? MEDIA_LIMITS.image.maxBytes
    : MEDIA_LIMITS.video.maxBytes;
}

/**
 * The reason of a FAILED item. The API sends the code; the PWA shows the pt-BR text from its dictionary.
 * The worker writes only these codes to `ExerciseMedia.failReason`.
 */
export const MediaFailReason = z.enum([
  /** The bytes are not an accepted image or video (the worker checks the content, not the extension). */
  'UNSUPPORTED_TYPE',
  /** The file is larger than the RN40 limit. */
  'TOO_LARGE',
  /** The video is longer than the RN40 limit. */
  'TOO_LONG',
  /** The worker cannot decode the file. */
  'CORRUPT_FILE',
  /** The raw object is not in the raw bucket. */
  'UPLOAD_MISSING',
  /** Other errors (timeout, memory limit, and so on). */
  'PROCESSING_ERROR',
]);
export type MediaFailReason = z.infer<typeof MediaFailReason>;

/** Maps a stored `failReason` to a code. A value that is not a known code becomes `PROCESSING_ERROR`. */
export function toMediaFailReason(value: string | null): MediaFailReason | null {
  if (value === null) return null;
  const parsed = MediaFailReason.safeParse(value);
  return parsed.success ? parsed.data : 'PROCESSING_ERROR';
}

const dimension = z.number().int().min(1).max(16_384);
const byteCount = z.number().int().min(0);

/** The names of the processed variants (section 15.3). */
export const MEDIA_VARIANT_NAMES = ['thumb', 'full', 'video', 'poster'] as const;
export const MediaVariantName = z.enum(MEDIA_VARIANT_NAMES);
export type MediaVariantName = z.infer<typeof MediaVariantName>;

/** One processed file, as the API sends it. `url` is the stable CDN URL (the offline cache uses it as key). */
export const ExerciseMediaVariant = z.object({
  url: z.url({ protocol: /^https?$/ }),
  width: dimension,
  height: dimension,
  bytes: byteCount,
});
export type ExerciseMediaVariant = z.infer<typeof ExerciseMediaVariant>;

/** thumb: WebP 320 px. full: WebP 960 px (RepDB: the 512 px original). video: MP4 H.264. poster: WebP. */
export const ExerciseMediaVariants = z.object({
  thumb: ExerciseMediaVariant.optional(),
  full: ExerciseMediaVariant.optional(),
  video: ExerciseMediaVariant.optional(),
  poster: ExerciseMediaVariant.optional(),
});
export type ExerciseMediaVariants = z.infer<typeof ExerciseMediaVariants>;

/**
 * One processed file, as the worker stores it in `ExerciseMedia.variants` (JSON). The database keeps the
 * key in the public bucket, not the URL, because the CDN base URL can change.
 */
export const StoredMediaVariant = z.object({
  key: z.string().min(1).max(256),
  width: dimension,
  height: dimension,
  bytes: byteCount,
});
export type StoredMediaVariant = z.infer<typeof StoredMediaVariant>;

export const StoredMediaVariants = z.object({
  thumb: StoredMediaVariant.optional(),
  full: StoredMediaVariant.optional(),
  video: StoredMediaVariant.optional(),
  poster: StoredMediaVariant.optional(),
});
export type StoredMediaVariants = z.infer<typeof StoredMediaVariants>;

/** Converts the stored variants to the API shape. `urlOf` gives the public URL of a key. */
export function toPublicVariants(
  stored: StoredMediaVariants,
  urlOf: (key: string) => string,
): ExerciseMediaVariants {
  const out: ExerciseMediaVariants = {};
  for (const name of MEDIA_VARIANT_NAMES) {
    const variant = stored[name];
    if (variant) {
      out[name] = {
        url: urlOf(variant.key),
        width: variant.width,
        height: variant.height,
        bytes: variant.bytes,
      };
    }
  }
  return out;
}

/** The sum of the bytes of all variants of one item. The storage quota (section 15.3) adds these sums. */
export function variantsBytes(
  variants: StoredMediaVariants | ExerciseMediaVariants | null | undefined,
): number {
  if (!variants) return 0;
  let total = 0;
  for (const name of MEDIA_VARIANT_NAMES) total += variants[name]?.bytes ?? 0;
  return total;
}

/** A YouTube video id: 11 characters of the URL-safe base64 alphabet. */
export const YOUTUBE_ID_PATTERN = /^[A-Za-z0-9_-]{11}$/;
export const YoutubeId = z.string().regex(YOUTUBE_ID_PATTERN);

const YOUTUBE_HOSTS = new Set([
  'youtube.com',
  'www.youtube.com',
  'm.youtube.com',
  'youtube-nocookie.com',
  'www.youtube-nocookie.com',
]);
const YOUTU_BE_HOSTS = new Set(['youtu.be', 'www.youtu.be']);
const YOUTUBE_PATH = /^\/(?:embed|shorts|live|v)\/([^/]+)\/?$/;

function idOrNull(candidate: string | null | undefined): string | null {
  return candidate && YOUTUBE_ID_PATTERN.test(candidate) ? candidate : null;
}

/**
 * Returns the video id of a YouTube URL, or null. Accepted hosts: youtube.com, youtu.be, and
 * youtube-nocookie.com (with `www.`, and `m.` for youtube.com). Accepted forms: `/watch?v=<id>`,
 * `/embed/<id>`, `/shorts/<id>`, `/live/<id>`, `/v/<id>`, and `youtu.be/<id>`.
 * A URL with credentials, a port, or a scheme other than http or https gives null.
 */
export function parseYoutubeId(input: string): string | null {
  let url: URL;
  try {
    url = new URL(input.trim());
  } catch {
    return null;
  }
  if (url.protocol !== 'https:' && url.protocol !== 'http:') return null;
  if (url.username || url.password || url.port) return null;
  const host = url.hostname.toLowerCase();
  if (YOUTU_BE_HOSTS.has(host)) return idOrNull(/^\/([^/]+)\/?$/.exec(url.pathname)?.[1]);
  if (!YOUTUBE_HOSTS.has(host)) return null;
  if (url.pathname === '/watch' || url.pathname === '/watch/') {
    return idOrNull(url.searchParams.get('v'));
  }
  return idOrNull(YOUTUBE_PATH.exec(url.pathname)?.[1]);
}

/** Section 15.5: the player uses youtube-nocookie.com (the CSP allows it in `frame-src`). */
export function youtubeEmbedUrl(youtubeId: string): string {
  return `https://www.youtube-nocookie.com/embed/${youtubeId}`;
}

/** Section 15.3: the thumbnail of a YouTube item comes from YouTube. */
export function youtubeThumbnailUrl(youtubeId: string): string {
  return `https://i.ytimg.com/vi/${youtubeId}/hqdefault.jpg`;
}

const Caption = z.string().trim().min(1).max(MEDIA_CAPTION_MAX_LENGTH);

/** Read DTO of one media item (trainer area and admin console). */
export const ExerciseMedia = z.object({
  id: uuid,
  exerciseId: uuid,
  owner: MediaOwner,
  /** Null = platform media (RN37). */
  tenantId: uuid.nullable(),
  kind: MediaKind,
  status: MediaStatus,
  /** Display order, from 0. */
  position: z.number().int().min(0),
  /** Null until the item is READY, and for YOUTUBE items. */
  variants: ExerciseMediaVariants.nullable(),
  durationSec: z.number().int().min(0).nullable(),
  youtubeId: YoutubeId.nullable(),
  caption: z.string().nullable(),
  /** Platform only (section 15.2.1): origin, license, and the credit that the page shows. */
  source: z.string().nullable(),
  license: z.string().nullable(),
  attribution: z.string().nullable(),
  failReason: MediaFailReason.nullable(),
  createdAt: isoDateTime,
});
export type ExerciseMedia = z.infer<typeof ExerciseMedia>;

/**
 * One READY item, as the client page gets it (RN38, section 15.5). Only metadata; the files come from the CDN.
 */
export const ResolvedExerciseMedia = ExerciseMedia.pick({
  id: true,
  kind: true,
  position: true,
  variants: true,
  durationSec: true,
  youtubeId: true,
  caption: true,
  attribution: true,
});
export type ResolvedExerciseMedia = z.infer<typeof ResolvedExerciseMedia>;

/** `GET /v1/exercises/:id/media`: the two lists with their status, and the list that the client sees (RN38). */
export const ExerciseMediaListResponse = z.object({
  tenant: z.array(ExerciseMedia),
  platform: z.array(ExerciseMedia),
  /** The owner of the list that the client page shows, or null when the client sees only the text. */
  visibleOwner: MediaOwner.nullable(),
});
export type ExerciseMediaListResponse = z.infer<typeof ExerciseMediaListResponse>;

/** The fields that the RN38 rule reads. */
export interface ResolvableMedia {
  id: string;
  status: MediaStatus;
  position: number;
}

export interface MediaResolution<T extends ResolvableMedia> {
  owner: MediaOwner | null;
  items: T[];
}

/**
 * Additive (finding R-A12): the RN38 display order of the media of one owner list. By position, then by id
 * when two items have the same position, so the order is the same on every read. The API and the PWA sort
 * with it.
 */
export function compareMediaOrder(
  a: { id: string; position: number },
  b: { id: string; position: number },
): number {
  return a.position - b.position || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);
}

function readyInOrder<T extends ResolvableMedia>(items: readonly T[]): T[] {
  return items
    .filter((item) => item.status === 'READY')
    .sort(compareMediaOrder)
    .slice(0, MAX_MEDIA_PER_EXERCISE);
}

/**
 * RN38 with the owner of the result. The tenant list wins when it has at least one READY item. Else the
 * platform list. Else nothing. The two lists never mix. Only READY items, by position, a maximum of 6.
 * The caller removes the soft-deleted items before the call.
 */
export function resolveExerciseMediaWithOwner<T extends ResolvableMedia>(
  tenantItems: readonly T[],
  platformItems: readonly T[],
): MediaResolution<T> {
  const tenant = readyInOrder(tenantItems);
  if (tenant.length > 0) return { owner: 'TENANT', items: tenant };
  const platform = readyInOrder(platformItems);
  if (platform.length > 0) return { owner: 'PLATFORM', items: platform };
  return { owner: null, items: [] };
}

/** RN38: the media list that the client sees. See `resolveExerciseMediaWithOwner`. */
export function resolveExerciseMedia<T extends ResolvableMedia>(
  tenantItems: readonly T[],
  platformItems: readonly T[],
): T[] {
  return resolveExerciseMediaWithOwner(tenantItems, platformItems).items;
}

/** The fields that the "usable" rule reads (additive, review finding R-A11). */
export interface UsableMediaCandidate extends ResolvableMedia {
  kind: MediaKind;
  variants: ExerciseMediaVariants | null;
  youtubeId: string | null;
}

/**
 * True when the client page can show the item: READY, and a YOUTUBE item needs its id, an IMAGE or VIDEO
 * item needs valid variants (a READY item with broken variants is a data error of the worker). The same
 * rule as `isUsable` of the API mapper.
 */
export function isUsableExerciseMedia(item: UsableMediaCandidate): boolean {
  if (item.status !== 'READY') return false;
  return item.kind === 'YOUTUBE' ? item.youtubeId !== null : item.variants !== null;
}

/**
 * RN38 as the client page gets it: `resolveExerciseMediaWithOwner` on the usable items only. The sheet
 * builder uses it on `GET .../media`, so its thumbnail agrees with `GET /v1/link/sheet`.
 */
export function resolveUsableExerciseMedia<T extends UsableMediaCandidate>(
  tenantItems: readonly T[],
  platformItems: readonly T[],
): MediaResolution<T> {
  return resolveExerciseMediaWithOwner(
    tenantItems.filter(isUsableExerciseMedia),
    platformItems.filter(isUsableExerciseMedia),
  );
}

/** The client page shape of one item. */
export function toResolvedExerciseMedia(item: ExerciseMedia): ResolvedExerciseMedia {
  return {
    id: item.id,
    kind: item.kind,
    position: item.position,
    variants: item.variants,
    durationSec: item.durationSec,
    youtubeId: item.youtubeId,
    caption: item.caption,
    attribution: item.attribution,
  };
}

/**
 * `POST /v1/exercises/:id/media/uploads` (and the admin route). The API gives a pre-signed URL into the raw
 * bucket and creates the item as PENDING. RN42: the trainer confirms the right to use the media.
 */
export const CreateExerciseMediaUploadRequest = z
  .object({
    contentType: ExerciseMediaContentType,
    sizeBytes: z.number().int().min(1).max(MEDIA_LIMITS.video.maxBytes),
    caption: Caption.optional(),
    rightsConfirmed: z.literal(true),
  })
  .superRefine((value, ctx) => {
    const max = maxBytesOfContentType(value.contentType);
    if (value.sizeBytes > max) {
      ctx.addIssue({
        code: 'custom',
        path: ['sizeBytes'],
        message: `A file of type ${value.contentType} must be ${max} bytes or less`,
      });
    }
  });
export type CreateExerciseMediaUploadRequest = z.infer<typeof CreateExerciseMediaUploadRequest>;

export const CreateExerciseMediaUploadResponse = z.object({
  mediaId: uuid,
  uploadUrl: z.string(),
  /** Headers that the browser must send with the PUT. */
  headers: z.record(z.string(), z.string()),
  expiresAt: isoDateTime,
});
export type CreateExerciseMediaUploadResponse = z.infer<typeof CreateExerciseMediaUploadResponse>;

/** `POST /v1/exercises/:id/media/youtube`. The item is READY at once. */
export const AddYoutubeMediaRequest = z.object({
  url: z
    .string()
    .trim()
    .max(2048)
    .refine((value) => parseYoutubeId(value) !== null, {
      message: 'Must be a video URL of youtube.com, youtu.be, or youtube-nocookie.com',
    }),
  caption: Caption.optional(),
  rightsConfirmed: z.literal(true),
});
export type AddYoutubeMediaRequest = z.infer<typeof AddYoutubeMediaRequest>;

/** `PUT /v1/exercises/:id/media/order`: all ids of the owner list, in the new order. */
export const ReorderExerciseMediaRequest = z.object({
  ids: z
    .array(uuid)
    .min(1)
    .max(MAX_MEDIA_PER_EXERCISE)
    .refine((ids) => new Set(ids).size === ids.length, { message: 'The ids must be unique' }),
});
export type ReorderExerciseMediaRequest = z.infer<typeof ReorderExerciseMediaRequest>;

/** `GET /v1/tenant/storage`: the bytes in use and the limit of the plan (section 15.3). */
export const TenantStorageUsage = z.object({
  usedBytes: byteCount,
  limitBytes: byteCount,
  plan: Plan,
});
export type TenantStorageUsage = z.infer<typeof TenantStorageUsage>;
