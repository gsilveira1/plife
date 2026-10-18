import { describe, expect, it } from 'vitest';
import { TransientJobError, classifyError } from '../../jobs/job-errors';
import { isTransientStorageError, storageCall } from './storage-errors';

function s3Error(name: string, status?: number): Error {
  return Object.assign(new Error('s3'), {
    name,
    $metadata: status === undefined ? {} : { httpStatusCode: status },
  });
}

describe('isTransientStorageError', () => {
  it('retries time-outs, throttling, server errors, and lost connections', () => {
    expect(isTransientStorageError(s3Error('TimeoutError'))).toBe(true);
    expect(isTransientStorageError(s3Error('SlowDown', 503))).toBe(true);
    expect(isTransientStorageError(s3Error('Unknown', 500))).toBe(true);
    expect(isTransientStorageError(s3Error('Unknown', 429))).toBe(true);
    expect(isTransientStorageError(Object.assign(new Error('reset'), { code: 'ECONNRESET' }))).toBe(
      true,
    );
  });

  it('does not retry an access error or a bad request', () => {
    expect(isTransientStorageError(s3Error('AccessDenied', 403))).toBe(false);
    expect(isTransientStorageError(s3Error('InvalidRequest', 400))).toBe(false);
    expect(isTransientStorageError(new Error('Invalid object key for the public bucket'))).toBe(
      false,
    );
    expect(isTransientStorageError('text')).toBe(false);
  });
});

describe('storageCall', () => {
  it('turns a transient storage error into a TransientJobError that the runner retries', async () => {
    const error = await storageCall('raw.get', () => Promise.reject(s3Error('TimeoutError'))).catch(
      (reason: unknown) => reason,
    );
    expect(error).toBeInstanceOf(TransientJobError);
    expect(classifyError(error)).toBe('transient');
  });

  it('passes a permanent error unchanged', async () => {
    const denied = s3Error('AccessDenied', 403);
    await expect(storageCall('raw.get', () => Promise.reject(denied))).rejects.toBe(denied);
  });

  it('returns the value of a successful call', async () => {
    expect(await storageCall('raw.head', () => Promise.resolve(7))).toBe(7);
  });
});
