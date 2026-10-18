import { describe, expect, it } from 'vitest';
import {
  objectsStillUsedWhere,
  pendingSweepWhere,
  publicKeysOf,
  purgeDeletedWhere,
  purgeRawWhere,
  stuckWhere,
} from './sweep-rules';

const NOW = new Date('2026-10-18T12:00:00.000Z');
const SHA = 'a'.repeat(64);
const MEDIA = '22222222-2222-4222-8222-222222222222';
const OPTIONS = { now: NOW, pendingAfterMinutes: 60, staleMinutes: 15 };

describe('pendingSweepWhere', () => {
  it('selects the old PENDING items with a raw key and the stale PROCESSING items', () => {
    expect(pendingSweepWhere(OPTIONS)).toEqual({
      deletedAt: null,
      rawKey: { not: null },
      kind: { in: ['IMAGE', 'VIDEO'] },
      OR: [
        { status: 'PENDING', createdAt: { lt: new Date('2026-10-18T11:00:00.000Z') } },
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

describe('purge rules', () => {
  it('deletes the raw original MEDIA_RAW_RETENTION_DAYS after the processing', () => {
    expect(purgeRawWhere(NOW, 30)).toEqual({
      rawKey: { not: null },
      processedAt: { lte: new Date('2026-09-18T12:00:00.000Z') },
    });
  });

  it('purges the items soft-deleted MEDIA_DELETED_RETENTION_DAYS ago', () => {
    expect(purgeDeletedWhere(NOW, 30)).toEqual({
      deletedAt: { lte: new Date('2026-09-18T12:00:00.000Z') },
    });
  });
});

describe('objectsStillUsedWhere (the sha256 rule)', () => {
  const cutoff = new Date('2026-09-18T12:00:00.000Z');

  it('keeps the objects while a different item that is not deleted has the same hash', () => {
    expect(objectsStillUsedWhere(SHA, MEDIA, cutoff)).toEqual({
      sha256: SHA,
      id: { not: MEDIA },
      OR: [{ deletedAt: null }, { deletedAt: { gt: cutoff } }],
    });
  });

  it('also keeps them while a different deleted item is still in its retention window', () => {
    const where = objectsStillUsedWhere(SHA, MEDIA, cutoff);
    expect(where.OR).toContainEqual({ deletedAt: { gt: cutoff } });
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
