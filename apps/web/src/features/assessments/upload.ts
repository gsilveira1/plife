import type { CreateUploadRequest, UploadTarget } from '@personallife/contracts';
import type { HttpClient } from '../../services/http.ts';
import { createUpload } from './api.ts';

export const MAX_UPLOAD_BYTES = 25 * 1024 * 1024;
export const IMAGE_TYPES = ['image/jpeg', 'image/png', 'image/webp'] as const;
export type ImageType = (typeof IMAGE_TYPES)[number];

export type UploadFailureReason = 'type' | 'size' | 'network' | 'rejected';

/** Failure of the direct PUT to the storage. The API error of the first step is an `HttpError`. */
export class UploadError extends Error {
  readonly reason: UploadFailureReason;
  readonly status: number | undefined;

  constructor(reason: UploadFailureReason, status?: number) {
    super(`Upload failed: ${reason}${status ? ` (${status})` : ''}`);
    this.name = 'UploadError';
    this.reason = reason;
    this.status = status;
  }
}

export interface UploadOptions {
  purpose: CreateUploadRequest['purpose'];
  onProgress?: (percent: number) => void;
  /** Test seam: the XHR constructor. */
  xhr?: () => XMLHttpRequest;
}

export function isImageType(type: string): type is ImageType {
  return (IMAGE_TYPES as readonly string[]).includes(type);
}

/**
 * Sends the bytes to the pre-signed URL with progress events. Resolves on 2xx. The exercise media upload
 * uses it too (its target has the same `uploadUrl` and `headers`).
 */
export function putToSignedUrl(
  target: Pick<UploadTarget, 'uploadUrl' | 'headers'>,
  file: Blob,
  onProgress?: (percent: number) => void,
  factory: () => XMLHttpRequest = () => new XMLHttpRequest(),
): Promise<void> {
  return new Promise((resolve, reject) => {
    const xhr = factory();
    xhr.open('PUT', target.uploadUrl);
    for (const [name, value] of Object.entries(target.headers)) xhr.setRequestHeader(name, value);
    xhr.upload.onprogress = (event) => {
      if (event.lengthComputable && onProgress)
        onProgress(Math.round((event.loaded / event.total) * 100));
    };
    xhr.onload = () => {
      if (xhr.status >= 200 && xhr.status < 300) {
        onProgress?.(100);
        resolve();
      } else {
        reject(new UploadError('rejected', xhr.status));
      }
    };
    xhr.onerror = () => reject(new UploadError('network'));
    xhr.onabort = () => reject(new UploadError('network'));
    xhr.send(file);
  });
}

/**
 * Upload flow of the media module: `POST /v1/media/uploads` for the target, then a direct PUT to the
 * signed URL. Returns the object key to send with the assessment.
 */
export async function uploadImage(
  http: HttpClient,
  file: File,
  options: UploadOptions,
): Promise<string> {
  if (!isImageType(file.type)) throw new UploadError('type');
  if (file.size === 0 || file.size > MAX_UPLOAD_BYTES) throw new UploadError('size');
  const target = await createUpload(http, {
    purpose: options.purpose,
    contentType: file.type,
    sizeBytes: file.size,
  });
  await putToSignedUrl(target, file, options.onProgress, options.xhr);
  return target.key;
}
