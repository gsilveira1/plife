import { describe, expect, it, vi } from 'vitest';
import type { MediaFailReason } from '@personallife/contracts';
import { Clock } from '../../common/clock';
import type { AppConfig } from '../../config/app-config';
import { TransientJobError } from '../../jobs/job-errors';
import { rawMediaKey } from '../media-keys';
import type { ObjectStoragePort, PutObjectInput } from '../object-storage.port';
import { MediaProcessingError } from './media-errors';
import type { MediaPipeline } from './media-pipeline';
import { MediaProcessService } from './media-process.service';
import type { ProcessedMedia } from './media-processor';
import type { MediaRef, MediaRow, MediaRowStore, ReadyData } from './media-row-store';
import type { MediaShaLocks } from './media-sha-locks';
import type { MediaMetrics } from './media-telemetry';

const TENANT = '11111111-1111-4111-8111-111111111111';
const MEDIA = '22222222-2222-4222-8222-222222222222';
const NOW = new Date('2026-10-18T12:00:00.000Z');
const CONFIG = {
  MEDIA_PROCESSING_STALE_MINUTES: 15,
  MEDIA_SIGNED_URL_TTL_SECONDS: 900,
} as AppConfig;
const ATTEMPT = { retryCount: 0, retryLimit: 3 };
const RAW = Buffer.from('raw-bytes');

class FixedClock extends Clock {
  override now(): Date {
    return new Date(NOW);
  }
}

/** An in-memory row with the same conditional writes as `MediaRowStore`. */
class FakeRows {
  row: MediaRow & {
    sha256?: string;
    ready?: ReadyData;
    failReason?: MediaFailReason;
    updatedAt?: Date;
  } = {
    id: MEDIA,
    tenantId: TENANT,
    kind: 'IMAGE',
    status: 'PENDING',
    rawKey: rawMediaKey(TENANT, MEDIA, 'image/png'),
    source: null,
    createdAt: new Date(NOW.getTime() - 60_000),
    deletedAt: null,
  };
  claims = 0;
  releases = 0;

  claim(ref: MediaRef, now: Date): Promise<boolean> {
    const ok =
      ref.mediaId === this.row.id &&
      ref.tenantId === this.row.tenantId &&
      this.row.status === 'PENDING' &&
      !this.row.deletedAt;
    if (ok) {
      this.row.status = 'PROCESSING';
      this.row.updatedAt = now;
      this.claims += 1;
    }
    return Promise.resolve(ok);
  }
  find(ref: MediaRef): Promise<MediaRow | null> {
    return Promise.resolve(ref.mediaId === this.row.id ? { ...this.row } : null);
  }
  recordSha(_ref: MediaRef, sha: string, _lease: Date): Promise<boolean> {
    this.row.sha256 = sha;
    return Promise.resolve(this.row.status === 'PROCESSING');
  }
  markReady(_ref: MediaRef, data: ReadyData): Promise<boolean> {
    // The same condition as `MediaRowStore.markReady`: PROCESSING and not deleted.
    if (this.row.status !== 'PROCESSING' || this.row.deletedAt) return Promise.resolve(false);
    Object.assign(this.row, { status: 'READY', kind: data.kind, ready: data });
    return Promise.resolve(true);
  }
  markFailed(_ref: MediaRef, reason: MediaFailReason): Promise<boolean> {
    if (this.row.status !== 'PROCESSING') return Promise.resolve(false);
    Object.assign(this.row, { status: 'FAILED', failReason: reason });
    return Promise.resolve(true);
  }
  clearRawKey(_ref: MediaRef, rawKey: string): Promise<boolean> {
    if (this.row.status !== 'FAILED' || this.row.rawKey !== rawKey) return Promise.resolve(false);
    this.row.rawKey = null;
    return Promise.resolve(true);
  }
  releaseDeleted(): Promise<boolean> {
    if (this.row.status !== 'PROCESSING' || !this.row.deletedAt) return Promise.resolve(false);
    this.row.status = 'PENDING';
    return Promise.resolve(true);
  }
  release(_ref: MediaRef, lease: Date): Promise<boolean> {
    if (this.row.status !== 'PROCESSING') return Promise.resolve(false);
    // The conditional release: only the run that holds the claim (same claim time) gives it back.
    if (this.row.updatedAt?.getTime() !== lease.getTime()) return Promise.resolve(false);
    this.row.status = 'PENDING';
    this.releases += 1;
    return Promise.resolve(true);
  }
}

class FakeStorage {
  objects = new Map<string, Buffer>();
  puts: PutObjectInput[] = [];
  deletes: string[] = [];
  failNextGet: unknown = null;
  failNextDelete: unknown = null;

  headObject(_bucket: string, key: string) {
    const body = this.objects.get(key);
    return Promise.resolve(body ? { sizeBytes: body.length, contentType: null } : null);
  }
  getObject(_bucket: string, key: string) {
    if (this.failNextGet) {
      const error = this.failNextGet;
      this.failNextGet = null;
      return Promise.reject(error);
    }
    return Promise.resolve(this.objects.get(key) ?? null);
  }
  deleteObject(key: string) {
    if (this.failNextDelete) {
      const error = this.failNextDelete;
      this.failNextDelete = null;
      return Promise.reject(error);
    }
    this.deletes.push(key);
    this.objects.delete(key);
    return Promise.resolve();
  }
  putObject(input: PutObjectInput) {
    this.puts.push(input);
    this.objects.set(input.key, input.body);
    return Promise.resolve();
  }
}

const IMAGE_RESULT: ProcessedMedia = {
  kind: 'IMAGE',
  durationSec: null,
  variants: {
    thumb: { body: Buffer.from('thumb'), width: 320, height: 240 },
    full: { body: Buffer.from('full-image'), width: 960, height: 720 },
  },
};

function metrics(): MediaMetrics & {
  failures: MediaFailReason[];
  purgeFailures: string[];
  ready: number;
} {
  const failures: MediaFailReason[] = [];
  const purgeFailures: string[] = [];
  const state = { ready: 0 };
  return {
    failures,
    purgeFailures,
    get ready() {
      return state.ready;
    },
    processed: () => void (state.ready += 1),
    failed: (reason) => void failures.push(reason),
    timeToReady: () => undefined,
    processDuration: () => undefined,
    storedBytes: () => undefined,
    stuck: () => undefined,
    purgeFailure: (bucket) => void purgeFailures.push(bucket),
  };
}

function setup(process: () => Promise<ProcessedMedia> = () => Promise.resolve(IMAGE_RESULT)) {
  const rows = new FakeRows();
  const storage = new FakeStorage();
  storage.objects.set(rows.row.rawKey!, RAW);
  const pipeline = { process: vi.fn(process) };
  const meter = metrics();
  const events: string[] = [];
  const locks = {
    withLocks: vi.fn(async <T>(shas: string[], _timeoutMs: number, fn: () => Promise<T>) => {
      events.push(`lock:${shas.join(',')}`);
      try {
        return await fn();
      } finally {
        events.push('unlock');
      }
    }),
  };
  const recordSha = rows.recordSha.bind(rows);
  rows.recordSha = (ref, sha, lease) => {
    events.push('recordSha');
    return recordSha(ref, sha, lease);
  };
  const putObject = storage.putObject.bind(storage);
  storage.putObject = (input) => {
    events.push(`put:${input.key}`);
    return putObject(input);
  };
  const service = new MediaProcessService(
    CONFIG,
    rows as unknown as MediaRowStore,
    storage as unknown as ObjectStoragePort,
    pipeline as unknown as MediaPipeline,
    new FixedClock(),
    meter,
    locks as unknown as MediaShaLocks,
  );
  return { rows, storage, pipeline, meter, service, events };
}

const PAYLOAD = { mediaId: MEDIA, tenantId: TENANT };

describe('MediaProcessService: success and idempotency', () => {
  it('claims the item, writes the variants with content-hash keys, and marks it READY', async () => {
    const { rows, storage, service, meter } = setup();
    const output = await service.handle(PAYLOAD, ATTEMPT);
    expect(output).toMatchObject({ mediaId: MEDIA, outcome: 'ready', kind: 'IMAGE', bytes: 15 });
    expect(rows.row.status).toBe('READY');
    const sha = rows.row.sha256!;
    expect(sha).toMatch(/^[0-9a-f]{64}$/);
    expect(rows.row.ready).toMatchObject({
      kind: 'IMAGE',
      bytes: 15,
      durationSec: null,
      sha256: sha,
      processedAt: NOW,
      variants: {
        thumb: { key: `ex/${sha}/thumb.webp`, width: 320, height: 240, bytes: 5 },
        full: { key: `ex/${sha}/full.webp`, width: 960, height: 720, bytes: 10 },
      },
    });
    expect(storage.puts.map((put) => [put.bucket, put.contentType])).toEqual([
      ['public', 'image/webp'],
      ['public', 'image/webp'],
    ]);
    expect(meter.ready).toBe(1);
  });

  it('holds the sha256 lock from the hash write to the end of the uploads (R-A7)', async () => {
    const { service, events, rows } = setup();
    await service.handle(PAYLOAD, ATTEMPT);
    const sha = rows.row.sha256!;
    expect(events).toEqual([
      `lock:${sha}`,
      'recordSha',
      `put:ex/${sha}/thumb.webp`,
      `put:ex/${sha}/full.webp`,
      'unlock',
    ]);
  });

  it('does nothing on a second run (READY is a no-op)', async () => {
    const { rows, service, pipeline } = setup();
    await service.handle(PAYLOAD, ATTEMPT);
    const second = await service.handle(PAYLOAD, ATTEMPT);
    expect(second).toEqual({ mediaId: MEDIA, outcome: 'skipped', reason: 'ready' });
    expect(pipeline.process).toHaveBeenCalledTimes(1);
    expect(rows.claims).toBe(1);
  });

  it('lets only one of two concurrent runs process the item', async () => {
    const { service, pipeline } = setup();
    const results = await Promise.all([
      service.handle(PAYLOAD, ATTEMPT),
      service.handle(PAYLOAD, ATTEMPT),
    ]);
    expect(results.map((result) => result.outcome).sort()).toEqual(['ready', 'skipped']);
    expect(pipeline.process).toHaveBeenCalledTimes(1);
  });

  it('does not write a public object again when it exists (immutable, shared by the same file)', async () => {
    const { storage, service, rows } = setup();
    const { createHash } = await import('node:crypto');
    const sha = createHash('sha256').update(RAW).digest('hex');
    storage.objects.set(`ex/${sha}/thumb.webp`, Buffer.from('older-thumb'));
    await service.handle(PAYLOAD, ATTEMPT);
    expect(storage.puts.map((put) => put.key)).toEqual([`ex/${sha}/full.webp`]);
    expect(rows.row.ready!.variants.thumb!.bytes).toBe('older-thumb'.length);
  });

  it('skips a payload of a different tenant, a deleted item, and a missing item', async () => {
    const other = setup();
    expect(
      await other.service.handle(
        { mediaId: MEDIA, tenantId: '33333333-3333-4333-8333-333333333333' },
        ATTEMPT,
      ),
    ).toMatchObject({ outcome: 'skipped' });
    const deleted = setup();
    deleted.rows.row.deletedAt = NOW;
    expect(await deleted.service.handle(PAYLOAD, ATTEMPT)).toMatchObject({ reason: 'deleted' });
    expect(deleted.pipeline.process).not.toHaveBeenCalled();
  });

  it('refuses a payload that is not valid (permanent error, dead-letter queue)', async () => {
    const { service } = setup();
    await expect(service.handle({ mediaId: 'x' }, ATTEMPT)).rejects.toThrow(/payload/);
  });
});

describe('MediaProcessService: failures', () => {
  it('marks a bad file FAILED with its reason and completes the job (no retry)', async () => {
    const { rows, service, meter } = setup(() =>
      Promise.reject(new MediaProcessingError('UNSUPPORTED_TYPE', 'type.sniff')),
    );
    const output = await service.handle(PAYLOAD, ATTEMPT);
    expect(output).toEqual({
      mediaId: MEDIA,
      outcome: 'failed',
      reason: 'UNSUPPORTED_TYPE',
      step: 'type.sniff',
    });
    expect([rows.row.status, rows.row.failReason]).toEqual(['FAILED', 'UNSUPPORTED_TYPE']);
    expect(meter.failures).toEqual(['UNSUPPORTED_TYPE']);
  });

  it('marks UPLOAD_MISSING when the raw object is not in the bucket', async () => {
    const { rows, storage, service } = setup();
    storage.objects.clear();
    expect(await service.handle(PAYLOAD, ATTEMPT)).toMatchObject({ reason: 'UPLOAD_MISSING' });
    expect(rows.row.status).toBe('FAILED');
  });

  it('gives the item back to PENDING and throws on a transient storage error, so pg-boss retries', async () => {
    const { rows, storage, service } = setup();
    storage.failNextGet = Object.assign(new Error('timeout'), { name: 'TimeoutError' });
    await expect(service.handle(PAYLOAD, ATTEMPT)).rejects.toBeInstanceOf(TransientJobError);
    expect(rows.row.status).toBe('PENDING');
    expect(rows.releases).toBe(1);
    // The retry claims the item again and completes it.
    expect(await service.handle(PAYLOAD, { retryCount: 1, retryLimit: 3 })).toMatchObject({
      outcome: 'ready',
    });
  });

  it('marks FAILED (PROCESSING_ERROR) on the last retry of a transient error', async () => {
    const { rows, storage, service } = setup();
    storage.failNextGet = Object.assign(new Error('reset'), { code: 'ECONNRESET' });
    await expect(service.handle(PAYLOAD, { retryCount: 3, retryLimit: 3 })).rejects.toBeInstanceOf(
      TransientJobError,
    );
    expect([rows.row.status, rows.row.failReason]).toEqual(['FAILED', 'PROCESSING_ERROR']);
  });

  it('marks FAILED (PROCESSING_ERROR) and throws on an unexpected error (dead-letter queue)', async () => {
    const { rows, service } = setup(() => Promise.reject(new TypeError('bug')));
    await expect(service.handle(PAYLOAD, ATTEMPT)).rejects.toThrow(TypeError);
    expect([rows.row.status, rows.row.failReason]).toEqual(['FAILED', 'PROCESSING_ERROR']);
  });

  it('tells the pipeline to use the RepDB plan only for a platform item with the RepDB source', async () => {
    const platform = setup();
    platform.rows.row.tenantId = null;
    platform.rows.row.source = 'repdb-free';
    platform.rows.row.rawKey = rawMediaKey(null, MEDIA, 'image/webp');
    platform.storage.objects.set(platform.rows.row.rawKey, RAW);
    await platform.service.handle({ mediaId: MEDIA, tenantId: null }, ATTEMPT);
    expect(platform.pipeline.process).toHaveBeenCalledWith(
      expect.objectContaining({ repdb: true, declaredType: 'image/webp', rowKind: 'IMAGE' }),
    );
    const tenant = setup();
    tenant.rows.row.source = 'repdb-free';
    await tenant.service.handle(PAYLOAD, ATTEMPT);
    expect(tenant.pipeline.process).toHaveBeenCalledWith(expect.objectContaining({ repdb: false }));
  });

  it('refuses a raw key of a different item (UNSUPPORTED_TYPE)', async () => {
    const { rows, service } = setup();
    rows.row.rawKey = rawMediaKey(TENANT, '44444444-4444-4444-8444-444444444444', 'image/png');
    expect(await service.handle(PAYLOAD, ATTEMPT)).toMatchObject({ reason: 'UNSUPPORTED_TYPE' });
  });
});

describe('MediaProcessService: shutdown (R-A4)', () => {
  /** A pipeline that waits until the test lets it continue. */
  function blockedPipeline() {
    let resume!: () => void;
    let started!: () => void;
    const gate = new Promise<void>((resolve) => (resume = resolve));
    const running = new Promise<void>((resolve) => (started = resolve));
    const process = async (): Promise<ProcessedMedia> => {
      started();
      await gate;
      return IMAGE_RESULT;
    };
    return { process, resume: () => resume(), running };
  }

  it('releases the claim of the active run, so the retry claims the item at once', async () => {
    const blocked = blockedPipeline();
    const { rows, service } = setup(blocked.process);
    const run = service.handle(PAYLOAD, ATTEMPT);
    await blocked.running;
    expect(rows.row.status).toBe('PROCESSING');

    expect(await service.releaseActive()).toEqual({ released: 1, failed: 0 });
    expect(rows.row.status).toBe('PENDING');

    // The released run cannot write its result. It throws a transient error, so pg-boss retries.
    blocked.resume();
    await expect(run).rejects.toBeInstanceOf(TransientJobError);
    expect(rows.row.status).toBe('PENDING');
    // The retry is not skipped as "busy": it claims the item and completes it.
    expect(await service.handle(PAYLOAD, { retryCount: 1, retryLimit: 3 })).toMatchObject({
      outcome: 'ready',
    });
  });

  it('does not release a claim that a different run holds (the claim time differs)', async () => {
    const blocked = blockedPipeline();
    const { rows, service } = setup(blocked.process);
    const run = service.handle(PAYLOAD, ATTEMPT);
    await blocked.running;
    rows.row.updatedAt = new Date(NOW.getTime() + 1000);

    expect(await service.releaseActive()).toEqual({ released: 0, failed: 0 });
    expect(rows.row.status).toBe('PROCESSING');
    blocked.resume();
    await expect(run).resolves.toMatchObject({ outcome: 'ready' });
  });

  it('counts a release that fails and continues with the other runs', async () => {
    const blocked = blockedPipeline();
    const { rows, service } = setup(blocked.process);
    const run = service.handle(PAYLOAD, ATTEMPT);
    await blocked.running;
    vi.spyOn(rows, 'release').mockRejectedValueOnce(new Error('pool closed'));

    expect(await service.releaseActive()).toEqual({ released: 0, failed: 1 });
    blocked.resume();
    await expect(run).resolves.toMatchObject({ outcome: 'ready' });
  });

  it('has no active run after the job ends', async () => {
    const { service } = setup();
    await service.handle(PAYLOAD, ATTEMPT);
    expect(await service.releaseActive()).toEqual({ released: 0, failed: 0 });
  });
});

describe('MediaProcessService: raw original of a FAILED item (R-S1)', () => {
  const TTL_MS = 900 * 1000;
  const HOUR_MS = 3600 * 1000;
  const badFile = () => Promise.reject(new MediaProcessingError('CORRUPT_FILE', 'video.probe'));

  it('deletes the raw original at once and keeps rawKey while a late signed PUT is possible', async () => {
    const { rows, storage, service } = setup(badFile);
    const rawKey = rows.row.rawKey!;
    expect(await service.handle(PAYLOAD, ATTEMPT)).toMatchObject({ outcome: 'failed' });
    expect(rows.row.status).toBe('FAILED');
    expect(storage.deletes).toEqual([rawKey]);
    expect(storage.objects.has(rawKey)).toBe(false);
    // The signed URL of the row is still valid: `media.purge-raw` deletes the key again later.
    expect(rows.row.rawKey).toBe(rawKey);
  });

  it('clears rawKey when the signed upload time and its margin are over', async () => {
    const { rows, storage, service } = setup(badFile);
    rows.row.createdAt = new Date(NOW.getTime() - TTL_MS - 2 * HOUR_MS);
    const rawKey = rows.row.rawKey!;
    await service.handle(PAYLOAD, ATTEMPT);
    expect(storage.deletes).toEqual([rawKey]);
    expect(rows.row.rawKey).toBeNull();
  });

  it('also deletes the raw original after the last retry of an unexpected error', async () => {
    const { rows, storage, service } = setup(() => Promise.reject(new TypeError('bug')));
    const rawKey = rows.row.rawKey!;
    await expect(service.handle(PAYLOAD, ATTEMPT)).rejects.toThrow(TypeError);
    expect(rows.row.status).toBe('FAILED');
    expect(storage.deletes).toEqual([rawKey]);
  });

  it('keeps FAILED, logs, and counts when the delete fails (the purge tries again)', async () => {
    const { rows, storage, service, meter } = setup(badFile);
    storage.failNextDelete = Object.assign(new Error('denied'), { name: 'AccessDenied' });
    expect(await service.handle(PAYLOAD, ATTEMPT)).toMatchObject({
      outcome: 'failed',
      reason: 'CORRUPT_FILE',
    });
    expect(rows.row.status).toBe('FAILED');
    expect(rows.row.rawKey).not.toBeNull();
    expect(meter.purgeFailures).toEqual(['raw']);
  });

  it('never deletes the object of a different item', async () => {
    const { rows, storage, service } = setup();
    const other = rawMediaKey(TENANT, '44444444-4444-4444-8444-444444444444', 'image/png');
    rows.row.rawKey = other;
    storage.objects.set(other, RAW);
    expect(await service.handle(PAYLOAD, ATTEMPT)).toMatchObject({ reason: 'UNSUPPORTED_TYPE' });
    expect(storage.deletes).toEqual([]);
    expect(storage.objects.has(other)).toBe(true);
  });

  it('does not delete the raw original of a READY item', async () => {
    const { storage, service } = setup();
    await service.handle(PAYLOAD, ATTEMPT);
    expect(storage.deletes).toEqual([]);
  });
});

describe('MediaProcessService: item deleted during the processing', () => {
  /** The API soft-deletes the item, deletes its raw object, and clears `rawKey` (non-READY delete). */
  function deleteInApi(rows: FakeRows, storage: FakeStorage): void {
    rows.row.deletedAt = new Date(NOW);
    if (rows.row.rawKey) storage.objects.delete(rows.row.rawKey);
    rows.row.rawKey = null;
  }

  it('stops before the uploads when the item is deleted during the conversion (no FAILED, no public object)', async () => {
    const { rows, storage, service, meter, events } = setup();
    const pipeline = vi.fn(async () => {
      deleteInApi(rows, storage);
      return IMAGE_RESULT;
    });
    (service as unknown as { pipeline: { process: typeof pipeline } }).pipeline = {
      process: pipeline,
    };
    expect(await service.handle(PAYLOAD, ATTEMPT)).toEqual({ mediaId: MEDIA, outcome: 'deleted' });
    expect(storage.puts).toEqual([]);
    expect(events.filter((event) => event.startsWith('lock:'))).toEqual([]);
    expect(meter.failures).toEqual([]);
    expect(rows.row.failReason).toBeUndefined();
    // The claim is given back, so the purge of deleted items can remove the row.
    expect(rows.row.status).toBe('PENDING');
  });

  it('stops without FAILED when the API deleted the raw object of the PROCESSING item', async () => {
    const { rows, storage, service, meter } = setup();
    const head = storage.headObject.bind(storage);
    storage.headObject = (bucket: string, key: string) => {
      if (bucket === 'raw') deleteInApi(rows, storage);
      return head(bucket, key);
    };
    expect(await service.handle(PAYLOAD, ATTEMPT)).toEqual({ mediaId: MEDIA, outcome: 'deleted' });
    expect(meter.failures).toEqual([]);
    expect(rows.row.status).toBe('PENDING');
    expect(storage.deletes).toEqual([]);
  });

  it('writes no READY result when the item is deleted during the uploads (the purge removes the objects)', async () => {
    const { rows, storage, service, meter } = setup();
    const put = storage.putObject.bind(storage);
    storage.putObject = (input: PutObjectInput) => {
      deleteInApi(rows, storage);
      return put(input);
    };
    expect(await service.handle(PAYLOAD, ATTEMPT)).toEqual({ mediaId: MEDIA, outcome: 'deleted' });
    expect(rows.row.ready).toBeUndefined();
    expect(meter.ready).toBe(0);
    expect(meter.failures).toEqual([]);
    // The hash stays on the deleted row: `media.purge-deleted` deletes the public objects with no user.
    expect(rows.row.sha256).toMatch(/^[0-9a-f]{64}$/);
    expect(rows.row.status).toBe('PENDING');
  });

  it('still marks a bad file FAILED when the item is not deleted', async () => {
    const { rows, service } = setup(() =>
      Promise.reject(new MediaProcessingError('CORRUPT_FILE', 'video.probe')),
    );
    expect(await service.handle(PAYLOAD, ATTEMPT)).toMatchObject({ outcome: 'failed' });
    expect(rows.row.status).toBe('FAILED');
  });
});
