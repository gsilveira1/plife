import { describe, expect, it, vi } from 'vitest';
import type { AppConfig } from '../../config/app-config';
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
