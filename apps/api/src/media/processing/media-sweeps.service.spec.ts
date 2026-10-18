import { describe, expect, it, vi } from 'vitest';
import { loadConfig } from '../../config/app-config';
import type { AppConfig } from '../../config/app-config';
import { rawMediaKey } from '../media-keys';
import type { ObjectStoragePort } from '../object-storage.port';
import type { MediaShaLocks } from './media-sha-locks';
import type { MediaDatabases } from './media-row-store';
import { MediaSweepsService } from './media-sweeps.service';
import type { MediaMetrics } from './media-telemetry';

const TENANT = '11111111-1111-4111-8111-111111111111';
const NOW = new Date('2026-10-18T12:00:00.000Z');
const CONFIG = {
  MEDIA_RAW_RETENTION_DAYS: 30,
  MEDIA_DELETED_RETENTION_DAYS: 30,
  MEDIA_SIGNED_URL_TTL_SECONDS: 900,
  MEDIA_PENDING_SWEEP_AFTER_MINUTES: 60,
  MEDIA_PROCESSING_STALE_MINUTES: 15,
} as AppConfig;

const METRICS: MediaMetrics = {
  processed: () => undefined,
  failed: () => undefined,
  timeToReady: () => undefined,
  processDuration: () => undefined,
  storedBytes: () => undefined,
  stuck: () => undefined,
  purgeFailure: () => undefined,
};

function sha(n: number): string {
  return n.toString(16).padStart(64, '0');
}

/** Deleted rows of one tenant, past the retention; `shared` hashes still have a user elsewhere. */
function setup(count: number, shared: Set<string>) {
  const rows = Array.from({ length: count }, (_, i) => ({
    id: `00000000-0000-4000-8000-${String(i).padStart(12, '0')}`,
    rawKey: null,
    sha256: sha(i),
    status: 'READY',
    kind: 'IMAGE',
    createdAt: new Date('2026-08-01T00:00:00.000Z'),
  }));
  let served = false;
  const tenantDb = {
    exerciseMedia: {
      findMany: vi.fn(async () => {
        if (served) return [];
        served = true;
        return rows;
      }),
      deleteMany: vi.fn(async () => ({ count: 1 })),
    },
  };
  const admin = {
    exerciseMedia: {
      count: vi.fn(async () => 0),
      groupBy: vi.fn(async (args: { where: { sha256: { in: string[] } } }) =>
        args.where.sha256.in
          .filter((value) => shared.has(value))
          .map((value) => ({ sha256: value })),
      ),
    },
  };
  const databases = { of: () => tenantDb, admin } as unknown as MediaDatabases;
  const locks = {
    withLocks: vi.fn(async (_shas: string[], _timeoutMs: number, fn: (db: unknown) => unknown) =>
      fn(admin),
    ),
  } as unknown as MediaShaLocks;
  const storage = { deleteObject: vi.fn(async () => undefined) };
  const service = new MediaSweepsService(
    CONFIG,
    databases,
    storage as unknown as ObjectStoragePort,
    METRICS,
    locks,
  );
  return { service, admin, tenantDb, storage, locks };
}

const SENDER = { insert: vi.fn(async () => []) };
const CONTEXT = { target: TENANT, window: 'w', now: NOW, sender: SENDER };

describe('MediaSweepsService purge-deleted (R-A10)', () => {
  it('reads the users of all the hashes of a page in one grouped query, not one count for each row', async () => {
    const { service, admin, tenantDb, storage } = setup(150, new Set([sha(3), sha(7)]));
    const counts = await service.run('media.purge-deleted', CONTEXT);
    expect(admin.exerciseMedia.count).not.toHaveBeenCalled();
    expect(admin.exerciseMedia.groupBy.mock.calls.length).toBeLessThanOrEqual(3);
    expect(counts).toMatchObject({ found: 150, done: 150, failed: 0, objectsKept: 2 });
    // Four public keys for each hash with no other user.
    expect(storage.deleteObject).toHaveBeenCalledTimes(148 * 4);
    expect(tenantDb.exerciseMedia.deleteMany).toHaveBeenCalledTimes(150);
  });

  it('holds the sha256 locks while it reads the users and deletes the public objects (R-A7)', async () => {
    const { service, locks } = setup(3, new Set());
    await service.run('media.purge-deleted', CONTEXT);
    const locked = (locks.withLocks as ReturnType<typeof vi.fn>).mock.calls.flatMap(
      (call) => call[0] as string[],
    );
    expect(locked.sort()).toEqual([sha(0), sha(1), sha(2)]);
  });
});

describe('MediaSweepsService sweep-pending with the patch 2 defaults', () => {
  const MINUTE = 60_000;
  const UPLOADED = '00000000-0000-4000-8000-000000000001';
  const NOT_UPLOADED = '00000000-0000-4000-8000-000000000002';
  const YOUNG = '00000000-0000-4000-8000-000000000003';
  const config = {
    ...CONFIG,
    MEDIA_PENDING_SWEEP_AFTER_MINUTES: loadConfig({
      DATABASE_URL: 'postgresql://u:p@localhost:5432/db',
      JWT_PRIVATE_KEY: 'private',
      JWT_PUBLIC_KEY: 'public',
      PUBLIC_WEB_URL: 'http://localhost:4321',
      ENCRYPTION_MASTER_KEY: Buffer.alloc(32, 1).toString('base64'),
    }).MEDIA_PENDING_SWEEP_AFTER_MINUTES,
  } as AppConfig;

  function pendingRow(id: string, ageMinutes: number) {
    return {
      id,
      rawKey: rawMediaKey(TENANT, id, 'image/jpeg'),
      sha256: null,
      status: 'PENDING' as const,
      kind: 'IMAGE' as const,
      createdAt: new Date(NOW.getTime() - ageMinutes * MINUTE),
    };
  }

  it('21 minutes after the creation: fails the item with no upload and sends the uploaded item', async () => {
    const rows = [pendingRow(UPLOADED, 21), pendingRow(NOT_UPLOADED, 21), pendingRow(YOUNG, 10)];
    let served = false;
    const tenantDb = {
      exerciseMedia: {
        findMany: vi.fn(async () => {
          if (served) return [];
          served = true;
          return rows;
        }),
        updateMany: vi.fn(async () => ({ count: 1 })),
      },
    };
    const databases = { of: () => tenantDb, admin: {} } as unknown as MediaDatabases;
    const storage = {
      headObject: vi.fn(async (_bucket: string, key: string) =>
        key.includes(UPLOADED) ? { sizeBytes: 10, contentType: 'image/jpeg' } : null,
      ),
    };
    const insert = vi.fn(async (_name: string, jobs: { id: string; data: { mediaId: string } }[]) =>
      jobs.map((job) => job.id),
    );
    const service = new MediaSweepsService(
      config,
      databases,
      storage as unknown as ObjectStoragePort,
      METRICS,
      {} as MediaShaLocks,
    );
    const counts = await service.run('media.sweep-pending', {
      target: TENANT,
      window: '20261018T1200',
      now: NOW,
      sender: { insert },
    });
    expect(counts).toMatchObject({ found: 3, enqueued: 1, missing: 1, failed: 0 });
    expect(insert).toHaveBeenCalledTimes(1);
    const sent = insert.mock.calls[0]![1].map((job) => job.data.mediaId);
    expect(sent).toEqual([UPLOADED]);
    expect(tenantDb.exerciseMedia.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({ id: NOT_UPLOADED, status: 'PENDING' }),
        data: expect.objectContaining({ status: 'FAILED', failReason: 'UPLOAD_MISSING' }),
      }),
    );
    // The young item still has a valid signed URL: no check of its upload.
    expect(storage.headObject).toHaveBeenCalledTimes(2);
  });
});
