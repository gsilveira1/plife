import type { MediaContentType } from './media-keys';

export interface PresignUploadInput {
  key: string;
  contentType: MediaContentType;
  sizeBytes: number;
  expiresInSeconds: number;
}

export interface PresignedUpload {
  url: string;
  /** Headers the browser must send with the PUT. */
  headers: Record<string, string>;
  expiresAt: Date;
}

/**
 * Object storage port (section 12: media and posture photos). The API never streams a file through itself in
 * production: the browser uploads and reads with pre-signed URLs. Adapters: `S3ObjectStorage` and `LocalObjectStorage`.
 */
export abstract class ObjectStoragePort {
  abstract presignUpload(input: PresignUploadInput): Promise<PresignedUpload>;
  abstract presignRead(key: string, expiresInSeconds: number): Promise<string>;
  abstract deleteObject(key: string): Promise<void>;
}
