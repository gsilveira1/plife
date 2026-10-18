import { readFileSync } from 'node:fs';
import path from 'node:path';
import {
  REPDB_ATTRIBUTION,
  REPDB_COMMIT,
  REPDB_LICENSE,
  REPDB_LICENSE_FILE,
  REPDB_SOURCE,
} from '@personallife/contracts';
import type { RawRepdbExercise } from '@personallife/contracts';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Mock } from 'vitest';
import { ExerciseMediaRepository } from '../../exercise-media/exercise-media.repository';
import type { PutObjectInput } from '../../media/object-storage.port';
import type { MediaJobSender } from './media-job-sender';
import { REPDB_LICENSE_SHA256, RepdbLicenseError } from './repdb-license';
import { importRepdbMedia, isWebp } from './repdb-media-import';
import type { RepdbMediaDb, RepdbMediaImportDeps } from './repdb-media-import';
import { RepdbFetchError } from './repdb-snapshot';

/** The accepted license text (the repository copy has the same bytes as the pinned commit). */
const LICENSE = readFileSync(
  path.resolve(
    __dirname,
    '..',
    '..',
    '..',
    '..',
    '..',
    'prisma',
    'seeds',
    'licenses',
    'repdb-free-v1.0.md',
  ),
);
const LICENSE_SHA = REPDB_LICENSE_SHA256;

const WEBP = Buffer.concat([Buffer.from('RIFF'), Buffer.alloc(4), Buffer.from('WEBPVP8 ')]);
const ID = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;

const ROWS: RawRepdbExercise[] = [
  {
    id: 'crunches',
    name_en: 'Crunches',
    images: {
      flat: { start: 'images/flat/crunches-start.webp', peak: 'images/flat/crunches-peak.webp' },
    },
  },
  {
    id: 'butterfly-stretch',
    name_en: 'Butterfly Stretch',
    images: { flat: { main: 'images/flat/butterfly-stretch-main.webp' } },
  },
  { id: 'no-images', name_en: 'No Images', images: {} },
];

interface MediaRow {
  id: string;
  tenantId: string | null;
  exerciseId: string;
  position: number;
  source: string | null;
  status: string;
  deletedAt: Date | null;
  [key: string]: unknown;
}

type Where = Record<string, unknown>;

function matches(row: MediaRow, where: Where): boolean {
  return Object.entries(where).every(([field, condition]) => {
    const value = row[field];
    if (condition && typeof condition === 'object' && 'in' in condition) {
      return (condition as { in: unknown[] }).in.includes(value);
    }
    return value === condition;
  });
}

/** An in-memory database with the operations that the import uses. */
function fakeDb(exercises: { id: string; sourceId: string }[]) {
  const media: MediaRow[] = [];
  const exerciseMedia = {
    findMany: vi.fn(async ({ where }: { where: Where }) => media.filter((m) => matches(m, where))),
    createMany: vi.fn(async ({ data }: { data: MediaRow[] }) => {
      media.push(...data.map((row) => ({ ...row, deletedAt: row.deletedAt ?? null })));
      return { count: data.length };
    }),
  };
  const tx = { $executeRaw: vi.fn(async () => 1), exerciseMedia };
  const db = {
    exercise: { findMany: vi.fn(async () => exercises) },
    exerciseMedia,
    $transaction: vi.fn(async (fn: (t: typeof tx) => Promise<unknown>) => fn(tx)),
  };
  return { db, media, tx, asDb: db as unknown as RepdbMediaDb };
}

function fakeJobs(overrides: Partial<MediaJobSender> = {}): MediaJobSender {
  return {
    queueExists: vi.fn(async () => true),
    send: vi.fn(async () => true),
    close: vi.fn(async () => undefined),
    ...overrides,
  };
}

function snapshotOf(files: Record<string, Buffer | number>) {
  return {
    read: vi.fn(async (filePath: string) => {
      const file = files[filePath];
      if (typeof file === 'number') throw new RepdbFetchError(filePath, file, `HTTP ${file}`);
      if (!file) throw new RepdbFetchError(filePath, 404, `HTTP 404 ${filePath}`);
      return file;
    }),
  };
}

const FILES = {
  [REPDB_LICENSE_FILE]: LICENSE,
  'exercises.json': Buffer.from(JSON.stringify({ exercises: ROWS })),
  'images/flat/crunches-start.webp': WEBP,
  'images/flat/crunches-peak.webp': WEBP,
  'images/flat/butterfly-stretch-main.webp': WEBP,
};

const EXERCISES = [
  { id: ID(1), sourceId: 'crunches' },
  { id: ID(2), sourceId: 'butterfly-stretch' },
  { id: ID(3), sourceId: 'no-images' },
];

describe('importRepdbMedia (section 15.2.1)', () => {
  let counter: number;
  let storage: {
    putObject: Mock<(input: PutObjectInput) => Promise<void>>;
    deleteObject: Mock<(key: string, bucket?: string) => Promise<void>>;
  };
  type LogFn = (data: Record<string, unknown>, message: string) => void;
  let logger: { info: Mock<LogFn>; warn: Mock<LogFn>; error: Mock<LogFn> };

  beforeEach(() => {
    counter = 100;
    storage = {
      putObject: vi.fn(async () => undefined),
      deleteObject: vi.fn(async () => undefined),
    };
    logger = { info: vi.fn<LogFn>(), warn: vi.fn<LogFn>(), error: vi.fn<LogFn>() };
  });

  const deps = (
    db: RepdbMediaDb,
    overrides: Partial<RepdbMediaImportDeps> = {},
  ): RepdbMediaImportDeps => ({
    db,
    storage,
    snapshot: snapshotOf(FILES),
    jobs: fakeJobs(),
    logger,
    concurrency: 1,
    newId: () => ID((counter += 1)),
    ...overrides,
  });

  it('puts each original in the raw bucket and creates the platform rows with the RepDB values', async () => {
    const { asDb, media } = fakeDb(EXERCISES);
    const jobs = fakeJobs();
    const report = await importRepdbMedia(deps(asDb, { jobs }));

    expect(report).toMatchObject({
      license: { commit: REPDB_COMMIT, sha256: LICENSE_SHA },
      exercises: 3,
      created: 3,
      skipped: 0,
      withoutImages: 1,
      failedExercises: 0,
      enqueued: 3,
      leftForSweep: 0,
    });
    const keys = storage.putObject.mock.calls.map(([input]) => input);
    expect(keys.map((input) => [input.bucket, input.key, input.contentType])).toEqual([
      ['raw', `exercise-media/platform/${ID(101)}.webp`, 'image/webp'],
      ['raw', `exercise-media/platform/${ID(102)}.webp`, 'image/webp'],
      ['raw', `exercise-media/platform/${ID(103)}.webp`, 'image/webp'],
    ]);
    const common = {
      tenantId: null,
      kind: 'IMAGE',
      status: 'PENDING',
      source: REPDB_SOURCE,
      license: REPDB_LICENSE,
      attribution: REPDB_ATTRIBUTION,
      sourceCommit: REPDB_COMMIT,
      createdById: null,
    };
    expect(media).toEqual([
      expect.objectContaining({
        ...common,
        id: ID(101),
        exerciseId: ID(1),
        position: 0,
        caption: 'Posição inicial',
        rawKey: `exercise-media/platform/${ID(101)}.webp`,
      }),
      expect.objectContaining({
        ...common,
        exerciseId: ID(1),
        position: 1,
        caption: 'Posição final',
      }),
      expect.objectContaining({ ...common, exerciseId: ID(2), position: 0, caption: null }),
    ]);
    expect(
      vi
        .mocked(jobs.send)
        .mock.calls.map(([id]) => id)
        .sort(),
    ).toEqual([ID(101), ID(102), ID(103)]);
  });

  it('runs a second time without new rows or new objects (idempotent)', async () => {
    const { asDb, media } = fakeDb(EXERCISES);
    await importRepdbMedia(deps(asDb));
    storage.putObject.mockClear();
    const jobs = fakeJobs({ send: vi.fn(async () => false) });
    const report = await importRepdbMedia(deps(asDb, { jobs }));
    expect(report).toMatchObject({ created: 0, skipped: 3, enqueued: 0, alreadyQueued: 3 });
    expect(media).toHaveLength(3);
    expect(storage.putObject).not.toHaveBeenCalled();
  });

  it('creates only the missing position and keeps a position that the admin removed', async () => {
    const { asDb, media } = fakeDb(EXERCISES);
    media.push(
      {
        id: ID(50),
        tenantId: null,
        exerciseId: ID(1),
        position: 0,
        source: REPDB_SOURCE,
        status: 'READY',
        deletedAt: null,
      },
      {
        id: ID(51),
        tenantId: null,
        exerciseId: ID(2),
        position: 0,
        source: REPDB_SOURCE,
        status: 'READY',
        deletedAt: new Date(),
      },
    );
    const report = await importRepdbMedia(deps(asDb));
    expect(report).toMatchObject({ created: 1, skipped: 2 });
    expect(
      media
        .filter((m) => m.exerciseId === ID(1))
        .map((m) => m.position)
        .sort(),
    ).toEqual([0, 1]);
    expect(media.filter((m) => m.exerciseId === ID(2))).toHaveLength(1);
  });

  it('skips an exercise with active platform media from a different source', async () => {
    const { asDb, media } = fakeDb(EXERCISES);
    media.push({
      id: ID(60),
      tenantId: null,
      exerciseId: ID(2),
      position: 0,
      source: null,
      status: 'READY',
      deletedAt: null,
    });
    const report = await importRepdbMedia(deps(asDb));
    expect(report).toMatchObject({ created: 2, skippedOtherMedia: 1 });
  });

  it('logs the HTTP status of a failed download, counts it, and continues with the next exercise', async () => {
    const { asDb, media } = fakeDb(EXERCISES);
    const snapshot = snapshotOf({ ...FILES, 'images/flat/crunches-peak.webp': 502 });
    const report = await importRepdbMedia(deps(asDb, { snapshot }));
    expect(report).toMatchObject({ created: 1, failedExercises: 1 });
    expect(report.failures).toEqual([
      {
        sourceId: 'crunches',
        path: 'images/flat/crunches-peak.webp',
        status: 502,
        reason: 'HTTP 502',
      },
    ]);
    expect(logger.warn).toHaveBeenCalledWith(
      expect.objectContaining({ sourceId: 'crunches', status: 502 }),
      'repdb media: exercise failed',
    );
    // No half exercise: the start image of the failed exercise is not written.
    expect(media.map((m) => m.exerciseId)).toEqual([ID(2)]);
    expect(storage.putObject).toHaveBeenCalledTimes(1);
  });

  it('refuses a file that is not a WebP image', async () => {
    const { asDb } = fakeDb(EXERCISES);
    const snapshot = snapshotOf({
      ...FILES,
      'images/flat/butterfly-stretch-main.webp': Buffer.from('<html>'),
    });
    const report = await importRepdbMedia(deps(asDb, { snapshot }));
    expect(report.failures).toEqual([
      expect.objectContaining({ sourceId: 'butterfly-stretch', reason: 'not a WebP image' }),
    ]);
  });

  it('throws before any write when the license check fails', async () => {
    const { db, asDb } = fakeDb(EXERCISES);
    const snapshot = snapshotOf({ ...FILES, [REPDB_LICENSE_FILE]: Buffer.from('new terms') });
    await expect(importRepdbMedia(deps(asDb, { snapshot }))).rejects.toBeInstanceOf(
      RepdbLicenseError,
    );
    expect(db.exercise.findMany).not.toHaveBeenCalled();
    expect(storage.putObject).not.toHaveBeenCalled();
  });

  it('deletes the originals and counts the exercise when the database write fails', async () => {
    const { db, asDb } = fakeDb(EXERCISES);
    db.$transaction.mockRejectedValueOnce(new Error('connection lost'));
    const report = await importRepdbMedia(deps(asDb));
    expect(report).toMatchObject({ created: 1, failedExercises: 1 });
    expect(storage.deleteObject.mock.calls).toEqual([
      [`exercise-media/platform/${ID(101)}.webp`, 'raw'],
      [`exercise-media/platform/${ID(102)}.webp`, 'raw'],
    ]);
  });

  it('deletes an unused original when a parallel import created the row first', async () => {
    const { asDb, media, tx } = fakeDb([EXERCISES[1]!]);
    tx.$executeRaw.mockImplementationOnce(async () => {
      media.push({
        id: ID(70),
        tenantId: null,
        exerciseId: ID(2),
        position: 0,
        source: REPDB_SOURCE,
        status: 'PENDING',
        deletedAt: null,
      });
      return 1;
    });
    const report = await importRepdbMedia(deps(asDb));
    expect(report).toMatchObject({ created: 0, skipped: 1 });
    expect(media).toHaveLength(1);
    expect(storage.deleteObject).toHaveBeenCalledWith(
      `exercise-media/platform/${ID(101)}.webp`,
      'raw',
    );
  });

  it('R-A6: an unexpected error of one exercise fails only that exercise, and the run waits for all the workers', async () => {
    const { asDb, media } = fakeDb(EXERCISES);
    let releaseSlow: () => void = () => undefined;
    const slow = new Promise<void>((resolve) => {
      releaseSlow = resolve;
    });
    const files = snapshotOf(FILES);
    const snapshot = {
      read: vi.fn(async (filePath: string) => {
        if (filePath === 'images/flat/crunches-peak.webp') {
          // Not a RepdbFetchError: for example a time-out that a dependency does not wrap.
          setTimeout(releaseSlow, 20);
          throw new DOMException('The operation was aborted due to timeout', 'TimeoutError');
        }
        if (filePath === 'images/flat/butterfly-stretch-main.webp') await slow;
        return files.read(filePath);
      }),
    };
    const report = await importRepdbMedia(deps(asDb, { snapshot, concurrency: 3 }));
    expect(report).toMatchObject({ created: 1, failedExercises: 1 });
    expect(report.failures).toEqual([
      {
        sourceId: 'crunches',
        path: 'images/flat/crunches-peak.webp',
        status: null,
        reason: 'read failed: TimeoutError',
      },
    ]);
    // The slow worker ended before the run returned.
    expect(media.map((m) => m.exerciseId)).toEqual([ID(2)]);
    // No orphan: the start image of the failed exercise was written and then deleted.
    const written = storage.putObject.mock.calls.map(([input]) => input.key);
    const deleted = storage.deleteObject.mock.calls.map(([key]) => key);
    const rowKeys = media.map((m) => m.rawKey);
    expect(written.filter((key) => !rowKeys.includes(key))).toEqual(deleted);
  });

  it('R-A6: an unexpected error after the raw write deletes the originals of the exercise', async () => {
    const { asDb, media, tx } = fakeDb([EXERCISES[0]!]);
    tx.$executeRaw.mockImplementationOnce(() => {
      throw new TypeError('unexpected');
    });
    const report = await importRepdbMedia(deps(asDb));
    expect(report).toMatchObject({ created: 0, failedExercises: 1 });
    expect(report.failures[0]!.reason).toBe('database write failed: TypeError');
    expect(media).toHaveLength(0);
    expect(storage.deleteObject.mock.calls.map(([key]) => key).sort()).toEqual(
      storage.putObject.mock.calls.map(([input]) => input.key).sort(),
    );
  });

  it('R-A6: a failed read of the PENDING items still gives the report', async () => {
    const { db, asDb } = fakeDb(EXERCISES);
    const findMany = db.exerciseMedia.findMany.getMockImplementation()!;
    db.exerciseMedia.findMany.mockImplementation(async (args: { where: Where }) => {
      if (args.where['status'] === 'PENDING') throw new Error('connection lost');
      return findMany(args);
    });
    const report = await importRepdbMedia(deps(asDb));
    expect(report).toMatchObject({ created: 3, enqueued: 0, enqueueFailed: true });
    expect(logger.error).toHaveBeenCalledWith(
      expect.objectContaining({ err: expect.any(Error) }),
      'repdb media: the PENDING items could not be sent, the worker sweep processes them',
    );
  });

  it('R-A8: takes the same advisory lock as the admin media routes for the platform list', async () => {
    const { asDb, tx } = fakeDb([EXERCISES[1]!]);
    await importRepdbMedia(deps(asDb));
    const adminTx = { $executeRaw: vi.fn(async () => 1) };
    await new ExerciseMediaRepository().lockOwner(adminTx as never, null);
    expect(tx.$executeRaw).toHaveBeenCalledTimes(1);
    expect(tx.$executeRaw.mock.calls[0]).toEqual(adminTx.$executeRaw.mock.calls[0]);
  });

  it('counts an exercise that the RepDB file does not have', async () => {
    const { asDb } = fakeDb([...EXERCISES, { id: ID(4), sourceId: 'removed-upstream' }]);
    const report = await importRepdbMedia(deps(asDb));
    expect(report.notInDataset).toBe(1);
  });

  it('leaves the rows PENDING for the sweep when the queue does not exist or the jobs are off', async () => {
    const first = fakeDb(EXERCISES);
    const noQueue = fakeJobs({ queueExists: vi.fn(async () => false) });
    expect(await importRepdbMedia(deps(first.asDb, { jobs: noQueue }))).toMatchObject({
      enqueued: 0,
      leftForSweep: 3,
    });
    expect(noQueue.send).not.toHaveBeenCalled();
    const second = fakeDb(EXERCISES);
    expect(await importRepdbMedia(deps(second.asDb, { jobs: null }))).toMatchObject({
      leftForSweep: 3,
    });
  });

  it('logs a failed job send and leaves the item for the sweep', async () => {
    const { asDb } = fakeDb(EXERCISES);
    const jobs = fakeJobs({
      send: vi.fn(async (id: string) => {
        if (id === ID(102)) throw new Error('timeout');
        return true;
      }),
    });
    const report = await importRepdbMedia(deps(asDb, { jobs }));
    expect(report).toMatchObject({ enqueued: 2, leftForSweep: 1 });
    expect(logger.error).toHaveBeenCalledWith(
      expect.objectContaining({ mediaId: ID(102) }),
      'repdb media: job send failed',
    );
  });
});

describe('isWebp', () => {
  it('checks the RIFF header', () => {
    expect(isWebp(WEBP)).toBe(true);
    expect(isWebp(Buffer.from('RIFF0000WAVE'))).toBe(false);
    expect(isWebp(Buffer.from('RIFF'))).toBe(false);
  });
});
