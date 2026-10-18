import type { ExerciseMediaContentType } from '@personallife/contracts';
import type { MediaContentType, StorageBucket } from './media-keys';

export type { StorageBucket } from './media-keys';

/** The buckets that take a browser upload or a signed read. The public bucket has stable URLs instead. */
export type SignedBucket = Exclude<StorageBucket, 'public'>;

/** Patch 1 (section 15.3): the objects of the public bucket never change, so the CDN and the PWA keep them. */
export const PUBLIC_MEDIA_CACHE_CONTROL = 'public, max-age=31536000, immutable';

export interface PresignUploadInput {
  /** Default: `private`. Exercise media uploads use `raw`. */
  bucket?: SignedBucket;
  key: string;
  contentType: MediaContentType | ExerciseMediaContentType;
  /** The adapter signs the exact size: the storage refuses a file of another size. */
  sizeBytes: number;
  expiresInSeconds: number;
}

export interface PresignedUpload {
  url: string;
  /** Headers the browser must send with the PUT. */
  headers: Record<string, string>;
  expiresAt: Date;
}

export interface PutObjectInput {
  bucket: StorageBucket;
  key: string;
  body: Buffer;
  contentType: string;
  /** Default: `PUBLIC_MEDIA_CACHE_CONTROL` for the public bucket, none for the other buckets. */
  cacheControl?: string;
}

export interface StoredObjectInfo {
  sizeBytes: number;
  contentType: string | null;
}

/** The Cache-Control header of a write. */
export function cacheControlOf(
  input: Pick<PutObjectInput, 'bucket' | 'cacheControl'>,
): string | undefined {
  return input.cacheControl ?? (input.bucket === 'public' ? PUBLIC_MEDIA_CACHE_CONTROL : undefined);
}

/**
 * Object storage port (section 12: media and posture photos; section 15.3: exercise media). The API never
 * streams a file through itself in production: the browser uploads and reads with pre-signed URLs.
 * The media worker reads the raw originals and writes the public variants through this port.
 * Each method checks that the key has the shape of its bucket (`assertKeyOfBucket`).
 * Adapters: `S3ObjectStorage` and `LocalObjectStorage`.
 */
export abstract class ObjectStoragePort {
  abstract presignUpload(input: PresignUploadInput): Promise<PresignedUpload>;
  abstract presignRead(
    key: string,
    expiresInSeconds: number,
    bucket?: SignedBucket,
  ): Promise<string>;
  /** Deletes the object. No error when the object does not exist. */
  abstract deleteObject(key: string, bucket?: StorageBucket): Promise<void>;
  /** The bytes of the object, or null when the object does not exist. */
  abstract getObject(bucket: StorageBucket, key: string): Promise<Buffer | null>;
  /** The size and the type of the object, or null when the object does not exist. */
  abstract headObject(bucket: StorageBucket, key: string): Promise<StoredObjectInfo | null>;
  /** Writes (or replaces) the object. */
  abstract putObject(input: PutObjectInput): Promise<void>;
}
