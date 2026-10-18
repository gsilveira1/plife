import { randomBytes } from 'node:crypto';
import { copyFile, mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {
  REPDB_ATTRIBUTION,
  REPDB_COMMIT,
  REPDB_LICENSE,
  REPDB_SOURCE,
  repdbImagesOf,
} from '@personallife/contracts';
import type { RawRepdbExercise } from '@personallife/contracts';
import { PrismaPg } from '@prisma/adapter-pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createPgBossMediaJobSender } from '../../src/admin/repdb/media-job-sender';
import type { MediaJobSender } from '../../src/admin/repdb/media-job-sender';
import { RepdbLicenseError } from '../../src/admin/repdb/repdb-license';
import { importRepdbMedia } from '../../src/admin/repdb/repdb-media-import';
import type { RepdbMediaImportDeps } from '../../src/admin/repdb/repdb-media-import';
import { RepdbSnapshot } from '../../src/admin/repdb/repdb-snapshot';
import { PrismaClient } from '../../src/generated/prisma/client';
import { createBoss } from '../../src/jobs/boss';
import { MEDIA_PROCESS_QUEUES } from '../../src/jobs/job-definitions';
import { installJobsSchema } from '../../src/jobs/jobs-schema';
import { LocalObjectStorage } from '../../src/media/local-object-storage';
import { createTestDatabase } from './harness';
import type { TestDatabase } from './harness';

const REPO_ROOT = path.resolve(__dirname, '..', '..', '..', '..');
const SAMPLE = path.join(REPO_ROOT, 'prisma', 'seeds', 'exercises.sample.json');
const LICENSE = path.join(REPO_ROOT, 'prisma', 'seeds', 'licenses', 'repdb-free-v1.0.md');

/** A minimal file with the RIFF/WEBP header and random bytes, so that each image is different. */
function fakeWebp(): Buffer {
  const body = Buffer.concat([Buffer.from('VP8 '), randomBytes(32)]);
  const size = Buffer.alloc(4);
  size.writeUInt32LE(body.length + 4);
  return Buffer.concat([Buffer.from('RIFF'), size, Buffer.from('WEBP'), body]);
}

/** A directory with the layout of the pinned commit: the sample data, the license, and fake images. */
async function writeSourceDir(dir: string, rows: RawRepdbExercise[]): Promise<number> {
  await mkdir(path.join(dir, 'images', 'flat'), { recursive: true });
  await copyFile(SAMPLE, path.join(dir, 'exercises.json'));
  await copyFile(LICENSE, path.join(dir, 'LICENSE-DATA.md'));
  let count = 0;
  for (const row of rows) {
    for (const image of repdbImagesOf(row).images) {
      await writeFile(path.join(dir, image.path), fakeWebp());
      count += 1;
    }
  }
  return count;
}

/** Section 15.2.1: the RepDB image import against PostgreSQL, the local storage, and pg-boss. */
describe('RepDB image import (section 15.2.1)', () => {
  let db: TestDatabase;
  let admin: PrismaClient;
  let jobs: MediaJobSender;
  let work: string;
  let storage: LocalObjectStorage;
  let imageCount: number;
  const logger = { info: () => undefined, warn: () => undefined, error: () => undefined };

  const deps = (sourceDir: string): RepdbMediaImportDeps => ({
    db: admin,
    storage,
    snapshot: new RepdbSnapshot({ sourceDir, cacheDir: path.join(work, 'cache') }),
    jobs,
    logger,
  });

  const jobCount = async (): Promise<number> => {
    const result = await db.ownerPool.query<{ count: string }>(
      'SELECT count(*)::text AS count FROM pgboss.job WHERE name = $1',
      [MEDIA_PROCESS_QUEUES.queue],
    );
    return Number(result.rows[0]!.count);
  };

  beforeAll(async () => {
    db = await createTestDatabase();
    await installJobsSchema(db.ownerUrl);
    // The media worker owns the queue; the test creates it in its place.
    const boss = createBoss({
      connectionString: db.ownerUrl,
      applicationName: 'repdb-media-test',
      migrate: false,
      worker: false,
      max: 1,
    });
    await boss.start();
    await boss.createQueue(MEDIA_PROCESS_QUEUES.queue);
    await boss.stop({ graceful: false });

    work = await mkdtemp(path.join(os.tmpdir(), 'pl-repdb-media-'));
    const rows = (JSON.parse(await readFile(SAMPLE, 'utf8')) as { exercises: RawRepdbExercise[] })
      .exercises;
    imageCount = await writeSourceDir(path.join(work, 'source'), rows);
    storage = new LocalObjectStorage({
      directory: path.join(work, 'media'),
      publicApiUrl: 'http://localhost:3000',
      signingKey: randomBytes(32),
    });
    // The admin role (BYPASSRLS), as in production.
    admin = new PrismaClient({ adapter: new PrismaPg({ connectionString: db.adminUrl }) });
    // The API role, which has the grants of the schema `pgboss`.
    jobs = await createPgBossMediaJobSender(db.appUrl, logger);
  });

  afterAll(async () => {
    await jobs.close();
    await admin.$disconnect();
    await db.drop();
    await rm(work, { recursive: true, force: true });
  });

  it('refuses to start when the license text changed, and writes nothing', async () => {
    const changed = path.join(work, 'changed');
    await writeSourceDir(changed, []);
    await writeFile(path.join(changed, 'LICENSE-DATA.md'), 'RepDB License v2.0: new terms');
    await expect(importRepdbMedia(deps(changed))).rejects.toBeInstanceOf(RepdbLicenseError);
    expect(await db.owner.exerciseMedia.count()).toBe(0);
  });

  it('creates one set of platform rows and one job for each item, also when it runs twice', async () => {
    expect(imageCount).toBe(10);
    const first = await importRepdbMedia(deps(path.join(work, 'source')));
    expect(first).toMatchObject({
      exercises: 6,
      created: 10,
      skipped: 0,
      failedExercises: 0,
      enqueued: 10,
      leftForSweep: 0,
    });

    const second = await importRepdbMedia(deps(path.join(work, 'source')));
    expect(second).toMatchObject({
      created: 0,
      skipped: 10,
      failedExercises: 0,
      enqueued: 0,
      alreadyQueued: 10,
    });

    const rows = await db.owner.exerciseMedia.findMany({
      include: { exercise: { select: { sourceId: true } } },
      orderBy: [{ exerciseId: 'asc' }, { position: 'asc' }],
    });
    expect(rows).toHaveLength(10);
    expect(await jobCount()).toBe(10);
    for (const row of rows) {
      expect(row).toMatchObject({
        tenantId: null,
        kind: 'IMAGE',
        status: 'PENDING',
        source: REPDB_SOURCE,
        license: REPDB_LICENSE,
        attribution: REPDB_ATTRIBUTION,
        sourceCommit: REPDB_COMMIT,
        createdById: null,
      });
      expect(row.rawKey).toBe(`exercise-media/platform/${row.id}.webp`);
      expect(await storage.getObject('raw', row.rawKey!)).not.toBeNull();
    }
    const crunches = rows.filter((row) => row.exercise.sourceId === 'crunches');
    expect(crunches.map((row) => [row.position, row.caption])).toEqual([
      [0, 'Posição inicial'],
      [1, 'Posição final'],
    ]);
    const stretch = rows.filter((row) => row.exercise.sourceId === 'butterfly-stretch');
    expect(stretch.map((row) => [row.position, row.caption])).toEqual([[0, null]]);
  });

  it('keeps a RepDB item that the admin removed and creates no new row for it', async () => {
    const removed = await db.owner.exerciseMedia.findFirstOrThrow({ where: { position: 0 } });
    await db.owner.exerciseMedia.update({
      where: { id: removed.id },
      data: { deletedAt: new Date() },
    });
    const report = await importRepdbMedia(deps(path.join(work, 'source')));
    expect(report).toMatchObject({ created: 0, skipped: 10 });
    expect(await db.owner.exerciseMedia.count()).toBe(10);
  });

  it('a tenant reads the platform rows through RLS but cannot change them', async () => {
    const tenantId = '7a1c2e3a-5b7d-4c8e-9f0a-1b2c3d4e5f61';
    const appPool = new PrismaClient({ adapter: new PrismaPg({ connectionString: db.appUrl }) });
    try {
      const visible = await appPool.$transaction(async (tx) => {
        await tx.$executeRaw`SELECT set_config('app.tenant_id', ${tenantId}, true)`;
        return tx.exerciseMedia.count({ where: { source: REPDB_SOURCE } });
      });
      expect(visible).toBe(10);
      const changed = await appPool.$transaction(async (tx) => {
        await tx.$executeRaw`SELECT set_config('app.tenant_id', ${tenantId}, true)`;
        return tx.exerciseMedia.updateMany({ data: { caption: 'x' } });
      });
      expect(changed.count).toBe(0);
    } finally {
      await appPool.$disconnect();
    }
  });
});
