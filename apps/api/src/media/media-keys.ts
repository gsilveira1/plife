import { randomUUID } from 'node:crypto';
import type {
  CreateUploadRequest,
  ExerciseMediaContentType,
  MediaVariantName,
} from '@personallife/contracts';

export type MediaPurpose = CreateUploadRequest['purpose'];
export type MediaContentType = CreateUploadRequest['contentType'];

/** File extension of each accepted content type. */
export const EXTENSION_BY_CONTENT_TYPE: Record<MediaContentType, string> = {
  'image/jpeg': 'jpg',
  'image/png': 'png',
  'image/webp': 'webp',
  'video/mp4': 'mp4',
};

/**
 * Review S7: the content types that each purpose accepts. `EXERCISE_MEDIA` stays in the frozen contract
 * enum (a removal is not additive), but no module uses it, so the API accepts no type for it.
 */
export const CONTENT_TYPES_BY_PURPOSE: Record<MediaPurpose, readonly MediaContentType[]> = {
  POSTURE_PHOTO: ['image/jpeg', 'image/png', 'image/webp'],
  EXERCISE_MEDIA: [],
};

/** The reason to refuse an upload of this purpose and type, as a validation error item. Null when it is allowed. */
export function uploadRefusal(
  purpose: MediaPurpose,
  contentType: MediaContentType,
): { path: 'purpose' | 'contentType'; message: string } | null {
  const allowed = CONTENT_TYPES_BY_PURPOSE[purpose];
  if (allowed.length === 0)
    return { path: 'purpose', message: `Uploads of purpose ${purpose} are not enabled` };
  if (!allowed.includes(contentType))
    return {
      path: 'contentType',
      message: `Purpose ${purpose} accepts only ${allowed.join(', ')}`,
    };
  return null;
}

const CONTENT_TYPE_BY_EXTENSION: Record<string, MediaContentType> = Object.fromEntries(
  Object.entries(EXTENSION_BY_CONTENT_TYPE).map(([type, ext]) => [ext, type as MediaContentType]),
);

const UUID = '[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}';

/** `tenants/<tenantId>/<purpose>/<uuid>.<ext>`. The only key shape the API accepts, so a key never walks the file system. */
export const OBJECT_KEY_PATTERN = new RegExp(
  `^tenants/(${UUID})/(POSTURE_PHOTO|EXERCISE_MEDIA)/(${UUID})\\.(jpg|png|webp|mp4)$`,
);

export interface ParsedObjectKey {
  tenantId: string;
  purpose: MediaPurpose;
  objectId: string;
  extension: string;
  contentType: MediaContentType;
}

export function parseObjectKey(key: string): ParsedObjectKey | null {
  const match = OBJECT_KEY_PATTERN.exec(key);
  if (!match) return null;
  const [, tenantId, purpose, objectId, extension] = match;
  const contentType = CONTENT_TYPE_BY_EXTENSION[extension!];
  if (!tenantId || !purpose || !objectId || !extension || !contentType) return null;
  return { tenantId, purpose: purpose as MediaPurpose, objectId, extension, contentType };
}

export function buildObjectKey(
  tenantId: string,
  purpose: MediaPurpose,
  contentType: MediaContentType,
): string {
  return `tenants/${tenantId}/${purpose}/${randomUUID()}.${EXTENSION_BY_CONTENT_TYPE[contentType]}`;
}

/** True when the key has the valid shape, belongs to the tenant and to the purpose, and has a type of the purpose. */
export function keyBelongsTo(key: string, tenantId: string, purpose: MediaPurpose): boolean {
  const parsed = parseObjectKey(key);
  return (
    parsed !== null &&
    parsed.tenantId === tenantId &&
    parsed.purpose === purpose &&
    uploadRefusal(purpose, parsed.contentType) === null
  );
}

// ---------------------------------------------------------------------------
// Patch 1: exercise media (section 15.3). Three buckets with disjoint key shapes, so a key also tells
// its bucket, and a private key can never go to the public bucket.
// ---------------------------------------------------------------------------

/**
 * `private`: posture photos and other private files (`S3_BUCKET`, signed URLs).
 * `raw`: the originals of the exercise media (`MEDIA_RAW_BUCKET`, private, deleted after the retention).
 * `public`: the processed exercise media (`MEDIA_PUBLIC_BUCKET`, public read behind the CDN, immutable).
 */
export const STORAGE_BUCKETS = ['private', 'raw', 'public'] as const;
export type StorageBucket = (typeof STORAGE_BUCKETS)[number];

/** File extension of each content type of an exercise media upload. */
export const RAW_MEDIA_EXTENSION_BY_CONTENT_TYPE: Record<ExerciseMediaContentType, string> = {
  'image/jpeg': 'jpg',
  'image/png': 'png',
  'image/webp': 'webp',
  'image/gif': 'gif',
  'video/mp4': 'mp4',
  'video/quicktime': 'mov',
};

const RAW_CONTENT_TYPE_BY_EXTENSION: Record<string, ExerciseMediaContentType> = Object.fromEntries(
  Object.entries(RAW_MEDIA_EXTENSION_BY_CONTENT_TYPE).map(([type, ext]) => [
    ext,
    type as ExerciseMediaContentType,
  ]),
);

/** `exercise-media/tenants/<tenantId>/<mediaId>.<ext>` or `exercise-media/platform/<mediaId>.<ext>`. */
export const RAW_MEDIA_KEY_PATTERN = new RegExp(
  `^exercise-media/(?:tenants/(${UUID})|platform)/(${UUID})\\.(jpg|png|webp|gif|mp4|mov)$`,
);

export interface ParsedRawMediaKey {
  /** Null = platform media. */
  tenantId: string | null;
  mediaId: string;
  extension: string;
  contentType: ExerciseMediaContentType;
}

/** The raw key of one exercise media item. The media id is the file name, so one item has one original. */
export function rawMediaKey(
  tenantId: string | null,
  mediaId: string,
  contentType: ExerciseMediaContentType,
): string {
  const owner = tenantId === null ? 'platform' : `tenants/${tenantId}`;
  const key = `exercise-media/${owner}/${mediaId}.${RAW_MEDIA_EXTENSION_BY_CONTENT_TYPE[contentType]}`;
  if (!RAW_MEDIA_KEY_PATTERN.test(key)) throw new Error('Invalid tenant id or media id');
  return key;
}

export function parseRawMediaKey(key: string): ParsedRawMediaKey | null {
  const match = RAW_MEDIA_KEY_PATTERN.exec(key);
  if (!match) return null;
  const [, tenantId, mediaId, extension] = match;
  const contentType = RAW_CONTENT_TYPE_BY_EXTENSION[extension!];
  if (!mediaId || !extension || !contentType) return null;
  return { tenantId: tenantId ?? null, mediaId, extension, contentType };
}

/** The file type of each processed variant: WebP images and an MP4 video. */
export const PUBLIC_VARIANT_FILE: Record<
  MediaVariantName,
  { extension: string; contentType: string }
> = {
  thumb: { extension: 'webp', contentType: 'image/webp' },
  full: { extension: 'webp', contentType: 'image/webp' },
  poster: { extension: 'webp', contentType: 'image/webp' },
  video: { extension: 'mp4', contentType: 'video/mp4' },
};

/** `ex/<sha256>/<variant>.<ext>`: the content hash makes the key stable and impossible to guess. */
export const PUBLIC_MEDIA_KEY_PATTERN =
  /^ex\/([0-9a-f]{64})\/(?:(thumb|full|poster)\.webp|(video)\.mp4)$/;

export interface ParsedPublicMediaKey {
  sha256: string;
  variant: MediaVariantName;
  contentType: string;
}

/** The public key of one variant. `sha256` is the lowercase hex digest of the original. */
export function publicMediaKey(sha256: string, variant: MediaVariantName): string {
  const key = `ex/${sha256}/${variant}.${PUBLIC_VARIANT_FILE[variant].extension}`;
  if (!PUBLIC_MEDIA_KEY_PATTERN.test(key)) throw new Error('Invalid SHA-256 digest');
  return key;
}

export function parsePublicMediaKey(key: string): ParsedPublicMediaKey | null {
  const match = PUBLIC_MEDIA_KEY_PATTERN.exec(key);
  if (!match) return null;
  const variant = (match[2] ?? match[3]) as MediaVariantName;
  return { sha256: match[1]!, variant, contentType: PUBLIC_VARIANT_FILE[variant].contentType };
}

/** The stable public URL of a key of the public bucket. `baseUrl` is `AppConfig.mediaPublicBaseUrl`. */
export function publicMediaUrl(baseUrl: string, key: string): string {
  if (!parsePublicMediaKey(key)) throw new Error('Invalid public media key');
  return `${baseUrl.replace(/\/$/, '')}/${key}`;
}

/** The content type of a key of `bucket`, or null when the key does not have the shape of the bucket. */
export function contentTypeOfKey(bucket: StorageBucket, key: string): string | null {
  switch (bucket) {
    case 'private':
      return parseObjectKey(key)?.contentType ?? null;
    case 'raw':
      return parseRawMediaKey(key)?.contentType ?? null;
    case 'public':
      return parsePublicMediaKey(key)?.contentType ?? null;
  }
}

/** The bucket of a key (the shapes are disjoint), or null when the key has no valid shape. */
export function bucketOfKey(key: string): StorageBucket | null {
  return STORAGE_BUCKETS.find((bucket) => contentTypeOfKey(bucket, key) !== null) ?? null;
}

/** Throws when the key does not have the shape of the bucket. The storage adapters call it first. */
export function assertKeyOfBucket(bucket: StorageBucket, key: string): void {
  if (contentTypeOfKey(bucket, key) === null)
    throw new Error(`Invalid object key for the ${bucket} bucket`);
}
