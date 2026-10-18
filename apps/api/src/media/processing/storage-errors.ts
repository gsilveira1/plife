import { TransientJobError, classifyError } from '../../jobs/job-errors';

/**
 * Errors of the object storage (S3 SDK v3: Tigris, MinIO, AWS) that a retry can help: time-outs,
 * throttling, and server errors. All other storage errors (access denied, bad request) are permanent.
 */
const TRANSIENT_STORAGE_NAMES = new Set([
  'TimeoutError',
  'RequestTimeout',
  'RequestTimeoutException',
  'NetworkingError',
  'SlowDown',
  'ServiceUnavailable',
  'InternalError',
  'ThrottlingException',
  'TooManyRequestsException',
]);

export function isTransientStorageError(error: unknown): boolean {
  if (classifyError(error) === 'transient') return true;
  if (typeof error !== 'object' || error === null) return false;
  const { name, $metadata } = error as { name?: unknown; $metadata?: { httpStatusCode?: number } };
  if (typeof name === 'string' && TRANSIENT_STORAGE_NAMES.has(name)) return true;
  const status = $metadata?.httpStatusCode;
  return status === 429 || (status !== undefined && status >= 500);
}

/**
 * Runs one storage call. A transient storage error becomes a `TransientJobError` (pg-boss retries the job
 * with the retry limit of the queue). Other errors pass unchanged.
 */
export async function storageCall<T>(step: string, call: () => Promise<T>): Promise<T> {
  try {
    return await call();
  } catch (error) {
    if (isTransientStorageError(error)) {
      throw new TransientJobError(`object storage error at ${step}`, { cause: error });
    }
    throw error;
  }
}
