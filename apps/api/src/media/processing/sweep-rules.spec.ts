import { describe, expect, it } from 'vitest';
import { loadConfig } from '../../config/app-config';
import { rawMediaKey } from '../media-keys';
import {
  lateUploadBefore,
  objectsStillUsedWhere,
  ownedRawKey,
  pendingBefore,
  rawKeyCandidates,
  pendingSweepWhere,
  publicKeysOf,
  purgeDeletedWhere,
  purgeRawWhere,
  stuckWhere,
  uploadMissingBefore,
} from './sweep-rules';

const NOW = new Date('2026-10-18T12:00:00.000Z');
const SHA = 'a'.repeat(64);
const MEDIA = '22222222-2222-4222-8222-222222222222';
const TENANT = '11111111-1111-4111-8111-111111111111';
const OPTIONS = {
  now: NOW,
  uploadMissingBefore: uploadMissingBefore(NOW, 900),
  pendingAfterMinutes: 60,
  staleMinutes: 15,
};
const PURGE = { now: NOW, retentionDays: 30, signedUrlTtlSeconds: 900, staleMinutes: 15 };

describe('pendingSweepWhere', () => {
  it('selects the old PENDING items with a raw key and the stale PROCESSING items', () => {
    expect(pendingSweepWhere(OPTIONS)).toEqual({
      deletedAt: null,
      rawKey: { not: null },
      kind: { in: ['IMAGE', 'VIDEO'] },
      OR: [
        { status: 'PENDING', createdAt: { lt: new Date('2026-10-18T11:00:00.000Z') } },
        // R-A3: the signed URL (15 min) and the grace (5 min) are over: the sweep checks the upload.
        { status: 'PENDING', createdAt: { lt: new Date('2026-10-18T11:40:00.000Z') } },
        { status: 'PROCESSING', updatedAt: { lt: new Date('2026-10-18T11:45:00.000Z') } },
      ],
    });
  });

  it('gives an upload in progress the time to end (a young PENDING item is not selected)', () => {
    const where = pendingSweepWhere(OPTIONS);
    const pending = (where.OR as { status: string; createdAt?: { lt: Date } }[])[0]!;
    expect(pending.createdAt!.lt.getTime()).toBeLessThan(NOW.getTime() - 59 * 60_000);
  });
});

describe('stuckWhere', () => {
  it('counts PROCESSING items older than 15 minutes and PENDING items 15 minutes after the sweep time', () => {
    expect(stuckWhere(OPTIONS)).toEqual({
      deletedAt: null,
      kind: { in: ['IMAGE', 'VIDEO'] },
      OR: [
        { status: 'PROCESSING', updatedAt: { lt: new Date('2026-10-18T11:45:00.000Z') } },
        {
          status: 'PENDING',
          rawKey: { not: null },
          createdAt: { lt: new Date('2026-10-18T10:45:00.000Z') },
        },
      ],
    });
  });
});

describe('upload windows (R-S1, R-A3)', () => {
  it('gives a late PUT the signed URL TTL plus 60 minutes', () => {
    expect(lateUploadBefore(NOW, 900)).toEqual(new Date('2026-10-18T10:45:00.000Z'));
  });

  it('declares an upload missing 5 minutes after the end of the signed URL', () => {
    expect(uploadMissingBefore(NOW, 900)).toEqual(new Date('2026-10-18T11:40:00.000Z'));
  });
});

describe('purge rules', () => {
  it('deletes the raw original after the retention, and of the deleted and FAILED items after the late PUT time', () => {
    expect(purgeRawWhere(PURGE)).toEqual({
      rawKey: { not: null },
      OR: [
        { processedAt: { lte: new Date('2026-09-18T12:00:00.000Z') } },
        {
          createdAt: { lt: new Date('2026-10-18T10:45:00.000Z') },
          OR: [{ deletedAt: { not: null } }, { status: 'FAILED' }],
        },
      ],
    });
  });

  it('purges the items soft-deleted before the retention, and the deleted items that never became READY', () => {
    expect(purgeDeletedWhere(PURGE)).toEqual({
      OR: [
        { deletedAt: { lte: new Date('2026-09-18T12:00:00.000Z') } },
        {
          deletedAt: { not: null },
          createdAt: { lt: new Date('2026-10-18T10:45:00.000Z') },
          OR: [
            { status: { in: ['PENDING', 'FAILED'] } },
            // A deleted item is never claimed again: a stale PROCESSING claim has no live run.
            { status: 'PROCESSING', updatedAt: { lt: new Date('2026-10-18T11:45:00.000Z') } },
          ],
        },
      ],
    });
  });
});

describe('objectsStillUsedWhere (the sha256 rule)', () => {
  const cutoff = new Date('2026-09-18T12:00:00.000Z');

  it('reads the users of all the hashes of a page, except the items of the page (R-A10)', () => {
    expect(objectsStillUsedWhere([SHA], [MEDIA], cutoff)).toEqual({
      sha256: { in: [SHA] },
      id: { notIn: [MEDIA] },
      OR: [{ deletedAt: null }, { deletedAt: { gt: cutoff } }],
    });
  });

  it('also keeps them while a different deleted item is still in its retention window', () => {
    const where = objectsStillUsedWhere([SHA], [MEDIA], cutoff);
    expect(where.OR).toContainEqual({ deletedAt: { gt: cutoff } });
  });
});

describe('rawKeyCandidates', () => {
  it('gives the stored key and the key of each accepted content type, once each', () => {
    const png = rawMediaKey(TENANT, MEDIA, 'image/png');
    const keys = rawKeyCandidates({ id: MEDIA, tenantId: TENANT, rawKey: null });
    expect(keys).toContain(png);
    expect(keys).toContain(rawMediaKey(TENANT, MEDIA, 'video/mp4'));
    expect(new Set(keys).size).toBe(keys.length);
    expect(rawKeyCandidates({ id: MEDIA, tenantId: TENANT, rawKey: png })).toEqual(keys);
  });

  it('never gives the stored key of a different item', () => {
    const other = rawMediaKey(TENANT, '44444444-4444-4444-8444-444444444444', 'image/png');
    expect(rawKeyCandidates({ id: MEDIA, tenantId: TENANT, rawKey: other })).not.toContain(other);
  });
});

describe('ownedRawKey', () => {
  it('gives the key only when it names an object of the row', () => {
    const key = rawMediaKey(TENANT, MEDIA, 'image/png');
    expect(ownedRawKey({ id: MEDIA, tenantId: TENANT, rawKey: key })).toBe(key);
    expect(ownedRawKey({ id: MEDIA, tenantId: null, rawKey: key })).toBeNull();
    const other = rawMediaKey(TENANT, '44444444-4444-4444-8444-444444444444', 'image/png');
    expect(ownedRawKey({ id: MEDIA, tenantId: TENANT, rawKey: other })).toBeNull();
    expect(ownedRawKey({ id: MEDIA, tenantId: TENANT, rawKey: 'not/a/key' })).toBeNull();
    expect(ownedRawKey({ id: MEDIA, tenantId: TENANT, rawKey: null })).toBeNull();
  });
});

describe('publicKeysOf', () => {
  it('gives the four public keys of a content hash', () => {
    expect(publicKeysOf(SHA).map((entry) => entry.key)).toEqual([
      `ex/${SHA}/thumb.webp`,
      `ex/${SHA}/full.webp`,
      `ex/${SHA}/video.mp4`,
      `ex/${SHA}/poster.webp`,
    ]);
  });
});

describe('patch 2: the maximum time of a PENDING item with the 15-minute sweep', () => {
  const MINUTE = 60_000;
  const config = loadConfig({
    DATABASE_URL: 'postgresql://u:p@localhost:5432/db',
    JWT_PRIVATE_KEY: 'private',
    JWT_PUBLIC_KEY: 'public',
    PUBLIC_WEB_URL: 'http://localhost:4321',
    ENCRYPTION_MASTER_KEY: Buffer.alloc(32, 1).toString('base64'),
  });
  // The default cron `*/15 * * * *` runs at the minutes 0, 15, 30, and 45 of each hour.
  const period = Number(/^\*\/(\d+) /.exec(config.JOBS_CRON_MEDIA_SWEEP_PENDING)![1]) * MINUTE;
  const start = Date.parse('2026-10-18T09:00:00.000Z');

  /** The first sweep run after `createdAt` that acts on the item, in minutes after `createdAt`. */
  function minutesUntilSwept(createdAt: Date, acts: (now: Date) => boolean): number {
    let run = Math.ceil(createdAt.getTime() / period) * period;
    while (!acts(new Date(run))) run += period;
    return (run - createdAt.getTime()) / MINUTE;
  }

  // One creation time for each 20 seconds of one hour: all the phases of the cron.
  const created = Array.from({ length: 180 }, (_, i) => new Date(start + i * 20_000));

  it('marks an item with no upload FAILED 20 to 35 minutes after its creation (R-A3)', () => {
    const waits = created.map((createdAt) =>
      minutesUntilSwept(
        createdAt,
        (now) => createdAt < uploadMissingBefore(now, config.MEDIA_SIGNED_URL_TTL_SECONDS),
      ),
    );
    expect(Math.min(...waits)).toBeGreaterThanOrEqual(20);
    expect(Math.max(...waits)).toBeLessThanOrEqual(35);
  });

  it('sends media.process for an uploaded item with no confirm in the same 20 to 35 minutes', () => {
    const waits = created.map((createdAt) =>
      minutesUntilSwept(
        createdAt,
        (now) =>
          createdAt <
          pendingBefore({ now, pendingAfterMinutes: config.MEDIA_PENDING_SWEEP_AFTER_MINUTES }),
      ),
    );
    expect(Math.min(...waits)).toBeGreaterThanOrEqual(20);
    expect(Math.max(...waits)).toBeLessThanOrEqual(35);
  });

  it('never sends media.process before the signed URL time plus the grace (an upload can still run)', () => {
    const now = new Date(start);
    expect(
      pendingBefore({
        now,
        pendingAfterMinutes: config.MEDIA_PENDING_SWEEP_AFTER_MINUTES,
      }).getTime(),
    ).toBeLessThanOrEqual(uploadMissingBefore(now, config.MEDIA_SIGNED_URL_TTL_SECONDS).getTime());
  });
});
