import { MediaDisabledError } from '../common/errors/domain-error';
import { ObjectStoragePort } from './object-storage.port';
import type { PresignedUpload, StoredObjectInfo } from './object-storage.port';

/**
 * Patch 2: the storage adapter of `MEDIA_ENABLED=false`. The process creates no S3 client and writes no
 * local file. Each call fails with 503 `MEDIA_DISABLED`, so a caller that the route guard does not cover
 * (for example the delete of the posture photos of the anonymization job) logs and counts the failure.
 */
export class DisabledObjectStorage extends ObjectStoragePort {
  presignUpload(): Promise<PresignedUpload> {
    return Promise.reject(new MediaDisabledError());
  }

  presignRead(): Promise<string> {
    return Promise.reject(new MediaDisabledError());
  }

  deleteObject(): Promise<void> {
    return Promise.reject(new MediaDisabledError());
  }

  getObject(): Promise<Buffer | null> {
    return Promise.reject(new MediaDisabledError());
  }

  headObject(): Promise<StoredObjectInfo | null> {
    return Promise.reject(new MediaDisabledError());
  }

  putObject(): Promise<void> {
    return Promise.reject(new MediaDisabledError());
  }
}
