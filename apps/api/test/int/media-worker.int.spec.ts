import { execFileSync } from 'node:child_process';
import { createHash, randomUUID } from 'node:crypto';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import type { TestingModule } from '@nestjs/testing';
import type { ExerciseMediaContentType, StoredMediaVariants } from '@personallife/contracts';
import sharp from 'sharp';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { inject } from 'vitest';
import type { PgBoss } from '../../src/jobs/boss';
import type { MediaJobsService as MediaJobsServiceType } from '../../src/jobs/media-jobs.service';
import { mediaProcessJobKeys, windowOf } from '../../src/jobs/job-definitions';
import { publicMediaKey, rawMediaKey } from '../../src/media/media-keys';
import type { ObjectStoragePort as ObjectStoragePortType } from '../../src/media/object-storage.port';
import type { MediaProcessService as MediaProcessServiceType } from '../../src/media/processing/media-process.service';
import { loadFfmpegStatic } from '../../src/media/processing/ffmpeg-binary';
import { createTestDatabase } from './harness';
import type { TestDatabase } from './harness';

/**
 * Patch 1 (section 15.7): the real media worker with real sharp and ffmpeg (`ffmpeg-static`) on small
 * samples that the setup generates. Storage: the local adapter in a temporary directory. The worker uses
 * the storage only through `ObjectStoragePort`, and `s3-object-storage.spec.ts` covers the S3 adapter, so
 * a MinIO container (an image pull and a new dev dependency) adds no coverage to the worker logic.
 */
const FAR_FUTURE_CRON = '0 0 1 1 *';
const DAY_MS = 24 * 3600 * 1000;
const FFMPEG = loadFfmpegStatic()!;

function ffmpeg(args: string[]): void {
  execFileSync(FFMPEG, ['-hide_banner', '-loglevel', 'error', '-y', ...args], { stdio: 'pipe' });
}

/** The tag ids of IFD0 of an EXIF block (0x8825 = the GPS IFD pointer). */
function exifIfd0Tags(exif: Buffer): number[] {
  const start = exif.indexOf('Exif\0\0') >= 0 ? exif.indexOf('Exif\0\0') + 6 : 0;
  const le = exif[start] === 0x49;
  const u16 = (at: number): number => (le ? exif.readUInt16LE(at) : exif.readUInt16BE(at));
  const u32 = (at: number): number => (le ? exif.readUInt32LE(at) : exif.readUInt32BE(at));
  const ifd = start + u32(start + 4);
  return Array.from({ length: u16(ifd) }, (_, i) => u16(ifd + 2 + i * 12));
}

function probe(file: string): string {
  try {
    execFileSync(FFMPEG, ['-hide_banner', '-i', file], { stdio: 'pipe' });
    return '';
  } catch (error) {
    return String((error as { stderr?: Buffer }).stderr ?? '');
  }
}

async function waitFor<T>(
  check: () => Promise<T | undefined>,
  what: string,
  timeoutMs = 45_000,
): Promise<T> {
  const deadline = Date.now() + timeoutMs;
  for (;;) {
    const value = await check();
    if (value !== undefined) return value;
    if (Date.now() > deadline) throw new Error(`Timeout: ${what}`);
    await new Promise((resolve) => setTimeout(resolve, 250));
  }
}

interface Samples {
  jpegGps: Buffer;
  smallPng: Buffer;
  repdbWebp: Buffer;
  animatedGif: Buffer;
  hevcMov: Buffer;
  longMp4: Buffer;
}

async function makeSamples(dir: string): Promise<Samples> {
  const jpegGps = await sharp({
    create: { width: 1600, height: 800, channels: 3, background: '#cc3333' },
  })
    .jpeg()
    .withMetadata({ orientation: 6 })
    .withExifMerge({
      IFD0: { Make: 'TestPhone' },
      IFD3: {
        GPSLatitudeRef: 'S',
        GPSLatitude: '30/1 1/1 0/1',
        GPSLongitudeRef: 'W',
        GPSLongitude: '51/1 13/1 0/1',
      },
    })
    .toBuffer();
  const smallPng = await sharp({
    create: { width: 200, height: 100, channels: 3, background: '#33cc66' },
  })
    .png()
    .toBuffer();
  const repdbWebp = await sharp({
    create: { width: 512, height: 512, channels: 3, background: '#ffffff' },
  })
    .webp()
    .toBuffer();
  const gif = path.join(dir, 'anim.gif');
  ffmpeg(['-f', 'lavfi', '-i', 'testsrc=size=64x48:rate=10', '-t', '1', gif]);
  const mov = path.join(dir, 'iphone.mov');
  ffmpeg([
    '-f',
    'lavfi',
    '-i',
    'testsrc=size=480x270:rate=15',
    '-f',
    'lavfi',
    '-i',
    'sine=frequency=440',
    '-t',
    '2',
    '-c:v',
    'libx265',
    '-preset',
    'ultrafast',
    '-tag:v',
    'hvc1',
    '-pix_fmt',
    'yuv420p',
    '-c:a',
    'aac',
    '-shortest',
    '-f',
    'mov',
    mov,
  ]);
  const long = path.join(dir, 'long.mp4');
  ffmpeg([
    '-f',
    'lavfi',
    '-i',
    'color=c=black:size=16x16:rate=1',
    '-t',
    '62',
    '-c:v',
    'libx264',
    '-preset',
    'ultrafast',
    '-pix_fmt',
    'yuv420p',
    long,
  ]);
  return {
    jpegGps,
    smallPng,
    repdbWebp,
    animatedGif: await readFile(gif),
    hevcMov: await readFile(mov),
    longMp4: await readFile(long),
  };
}

describe('media worker (patch 1, real sharp and ffmpeg)', () => {
  let db: TestDatabase;
  let moduleRef: TestingModule;
  let jobs: MediaJobsServiceType;
  let processing: MediaProcessServiceType;
  let storage: ObjectStoragePortType;
  let probeBoss: PgBoss;
  let mediaDir: string;
  let sampleDir: string;
  let samples: Samples;
  let tenantA: string;
  let tenantB: string;
  let exerciseId: string;
  let closed = false;

  beforeAll(async () => {
    db = await createTestDatabase();
    const { installJobsSchema } = await import('../../src/jobs/jobs-schema.js');
    await installJobsSchema(db.ownerUrl);
    mediaDir = await mkdtemp(path.join(os.tmpdir(), 'pl-media-worker-'));
    sampleDir = await mkdtemp(path.join(os.tmpdir(), 'pl-media-samples-'));
    samples = await makeSamples(sampleDir);

    const ctx = inject('pgTest');
    Object.assign(process.env, {
      NODE_ENV: 'test',
      DATABASE_URL: db.appUrl,
      DATABASE_URL_ADMIN: db.adminUrl,
      JWT_PRIVATE_KEY: ctx.jwtPrivateKey,
      JWT_PUBLIC_KEY: ctx.jwtPublicKey,
      PUBLIC_WEB_URL: 'http://localhost:4321',
      ENCRYPTION_MASTER_KEY: ctx.masterKey,
      LOG_LEVEL: process.env['TEST_LOG_LEVEL'] ?? 'silent',
      JOBS_ENABLED: 'true',
      JOBS_ROLE: 'worker',
      JOBS_POLL_INTERVAL_SECONDS: '0.5',
      JOBS_RETRY_DELAY_SECONDS: '1',
      JOBS_CRON_MEDIA_SWEEP_PENDING: FAR_FUTURE_CRON,
      JOBS_CRON_MEDIA_PURGE_RAW: FAR_FUTURE_CRON,
      JOBS_CRON_MEDIA_PURGE_DELETED: FAR_FUTURE_CRON,
      MEDIA_STORAGE: 'local',
      MEDIA_LOCAL_DIR: mediaDir,
      MEDIA_WORKER_CONCURRENCY: '2',
    });
    const { Test } = await import('@nestjs/testing');
    const { WorkerAppModule } = await import('../../src/media/processing/worker-app.module.js');
    moduleRef = await Test.createTestingModule({ imports: [WorkerAppModule] }).compile();
    await moduleRef.init();
    const { MediaJobsService } = await import('../../src/jobs/media-jobs.service.js');
    const { MediaProcessService } =
      await import('../../src/media/processing/media-process.service.js');
    const { ObjectStoragePort } = await import('../../src/media/object-storage.port.js');
    jobs = moduleRef.get(MediaJobsService);
    processing = moduleRef.get(MediaProcessService);
    storage = moduleRef.get(ObjectStoragePort);

    const { createBoss } = await import('../../src/jobs/boss.js');
    probeBoss = createBoss({
      connectionString: db.appUrl,
      applicationName: 'media-worker-int-probe',
      migrate: false,
      worker: false,
      max: 1,
    });
    await probeBoss.start();

    tenantA = (await db.owner.tenant.create({ data: { name: 'Media A' } })).id;
    tenantB = (await db.owner.tenant.create({ data: { name: 'Media B' } })).id;
    exerciseId = (await db.owner.exercise.findFirstOrThrow({ where: { tenantId: null } })).id;
  });

  afterAll(async () => {
    await probeBoss?.stop({ graceful: false });
    if (!closed) await moduleRef?.close();
    await db?.drop();
    await rm(mediaDir, { recursive: true, force: true });
    await rm(sampleDir, { recursive: true, force: true });
  });

  /** Inserts a PENDING item and puts its raw original into the raw bucket. */
  async function upload(
    tenantId: string | null,
    contentType: ExerciseMediaContentType,
    body: Buffer,
    extra: {
      kind?: 'IMAGE' | 'VIDEO';
      source?: string;
      createdAt?: Date;
      status?: 'PENDING' | 'PROCESSING' | 'READY' | 'FAILED';
      deletedAt?: Date;
      processedAt?: Date;
      sha256?: string;
      /** No raw object: the PUT to the signed URL never arrived. */
      noObject?: boolean;
    } = {},
  ): Promise<string> {
    const id = randomUUID();
    const rawKey = rawMediaKey(tenantId, id, contentType);
    if (!extra.noObject) await storage.putObject({ bucket: 'raw', key: rawKey, body, contentType });
    await db.owner.exerciseMedia.create({
      data: {
        id,
        tenantId,
        exerciseId,
        kind: extra.kind ?? (contentType.startsWith('video/') ? 'VIDEO' : 'IMAGE'),
        position: 0,
        rawKey,
        source: extra.source ?? null,
        ...(extra.createdAt ? { createdAt: extra.createdAt } : {}),
        ...(extra.status ? { status: extra.status } : {}),
        ...(extra.deletedAt ? { deletedAt: extra.deletedAt } : {}),
        ...(extra.processedAt ? { processedAt: extra.processedAt } : {}),
        ...(extra.sha256 ? { sha256: extra.sha256 } : {}),
      },
    });
    return id;
  }

  async function mediaRow(id: string) {
    return db.owner.exerciseMedia.findUnique({ where: { id } });
  }

  async function send(mediaId: string, tenantId: string | null): Promise<string | null> {
    return probeBoss.send('media.process', { mediaId, tenantId }, mediaProcessJobKeys(mediaId));
  }

  async function settled(mediaId: string) {
    return waitFor(async () => {
      const row = await db.owner.exerciseMedia.findUniqueOrThrow({ where: { id: mediaId } });
      return row.status === 'READY' || row.status === 'FAILED' ? row : undefined;
    }, `media ${mediaId} settles`);
  }

  async function publicObject(key: string): Promise<Buffer> {
    const body = await storage.getObject('public', key);
    expect(body).not.toBeNull();
    return body!;
  }

  it('starts with ffmpeg-static and creates the queue media.process with the policy exclusive', async () => {
    expect(jobs.state).toBe('running');
    expect(await probeBoss.getQueue('media.process')).toMatchObject({
      policy: 'exclusive',
      deadLetter: 'media.process.dlq',
    });
  });

  it('removes the EXIF GPS block of a phone JPEG, auto-rotates it, and makes WebP 320 px and 960 px', async () => {
    const before = await sharp(samples.jpegGps).metadata();
    expect(exifIfd0Tags(before.exif!)).toContain(0x8825);

    const id = await upload(tenantA, 'image/jpeg', samples.jpegGps);
    await send(id, tenantA);
    const row = await settled(id);
    expect(row.status).toBe('READY');
    expect(row.kind).toBe('IMAGE');
    const sha = createHash('sha256').update(samples.jpegGps).digest('hex');
    expect(row.sha256).toBe(sha);
    expect(row.processedAt).not.toBeNull();
    const variants = row.variants as StoredMediaVariants;
    // Orientation 6: the 1600x800 photo is shown as 800x1600.
    expect(variants.thumb).toMatchObject({
      key: publicMediaKey(sha, 'thumb'),
      width: 160,
      height: 320,
    });
    expect(variants.full).toMatchObject({
      key: publicMediaKey(sha, 'full'),
      width: 480,
      height: 960,
    });
    expect(row.bytes).toBe(variants.thumb!.bytes + variants.full!.bytes);
    for (const variant of [variants.thumb!, variants.full!]) {
      const meta = await sharp(await publicObject(variant.key)).metadata();
      expect(meta.format).toBe('webp');
      expect(meta.exif).toBeUndefined();
      expect(meta.xmp).toBeUndefined();
      expect(meta.orientation).toBeUndefined();
    }
  });

  it('never enlarges a PNG smaller than 320 px', async () => {
    const id = await upload(tenantA, 'image/png', samples.smallPng);
    await send(id, tenantA);
    const row = await settled(id);
    const variants = row.variants as StoredMediaVariants;
    expect(row.status).toBe('READY');
    expect([variants.thumb!.width, variants.thumb!.height]).toEqual([200, 100]);
    expect([variants.full!.width, variants.full!.height]).toEqual([200, 100]);
  });

  it('copies the 512 px RepDB original as the full image of a platform item (admin connection)', async () => {
    const id = await upload(null, 'image/webp', samples.repdbWebp, { source: 'repdb-free' });
    await send(id, null);
    const row = await settled(id);
    const variants = row.variants as StoredMediaVariants;
    expect(row.status).toBe('READY');
    expect(variants.full!.width).toBe(512);
    expect((await publicObject(variants.full!.key)).equals(samples.repdbWebp)).toBe(true);
    expect(variants.thumb!.width).toBe(320);
  });

  it('converts an animated GIF to an MP4 video with a poster (the kind becomes VIDEO)', async () => {
    const id = await upload(tenantA, 'image/gif', samples.animatedGif);
    await send(id, tenantA);
    const row = await settled(id);
    expect(row.status).toBe('READY');
    expect(row.kind).toBe('VIDEO');
    expect(row.durationSec).toBe(1);
    const variants = row.variants as StoredMediaVariants;
    expect(Object.keys(variants).sort()).toEqual(['poster', 'video']);
    expect([variants.video!.width, variants.video!.height]).toEqual([64, 48]);
    expect((await sharp(await publicObject(variants.poster!.key)).metadata()).format).toBe('webp');
  });

  it('converts an iPhone HEVC .mov to MP4 H.264 without audio, with faststart and a poster', async () => {
    const id = await upload(tenantB, 'video/quicktime', samples.hevcMov);
    await send(id, tenantB);
    const row = await settled(id);
    expect(row.status).toBe('READY');
    expect(row.durationSec).toBe(2);
    const variants = row.variants as StoredMediaVariants;
    expect([variants.video!.width, variants.video!.height]).toEqual([480, 270]);
    const file = path.join(sampleDir, 'out.mp4');
    const video = await publicObject(variants.video!.key);
    await writeFile(file, video);
    const report = probe(file);
    expect(report).toMatch(/Video: h264/);
    expect(report).toMatch(/yuv420p/);
    expect(report).not.toMatch(/Audio:/);
    // faststart: the moov atom comes before the mdat atom.
    expect(video.indexOf('moov')).toBeLessThan(video.indexOf('mdat'));
  });

  it('marks a file with a wrong declared type FAILED (UNSUPPORTED_TYPE) and writes nothing public', async () => {
    const id = await upload(tenantA, 'image/jpeg', samples.smallPng);
    await send(id, tenantA);
    const row = await settled(id);
    expect([row.status, row.failReason]).toEqual(['FAILED', 'UNSUPPORTED_TYPE']);
    expect(row.variants).toBeNull();
    expect(row.processedAt).not.toBeNull();
    // R-S1: the raw original of a FAILED item is deleted at once. The key stays for a late PUT.
    expect(row.rawKey).not.toBeNull();
    expect(await storage.headObject('raw', row.rawKey!)).toBeNull();
  });

  it('marks a video longer than 60 s FAILED (TOO_LONG, RN40)', async () => {
    const id = await upload(tenantA, 'video/mp4', samples.longMp4);
    await send(id, tenantA);
    const row = await settled(id);
    expect([row.status, row.failReason]).toEqual(['FAILED', 'TOO_LONG']);
  });

  it('is idempotent: a second run and a second send of a READY item do nothing', async () => {
    const id = await upload(tenantA, 'image/png', samples.smallPng);
    await send(id, tenantA);
    const first = await settled(id);
    const output = await processing.handle(
      { mediaId: id, tenantId: tenantA },
      { retryCount: 0, retryLimit: 3 },
    );
    expect(output).toEqual({ mediaId: id, outcome: 'skipped', reason: 'ready' });
    expect(await send(id, tenantA)).toBeNull();
    const again = await db.owner.exerciseMedia.findUniqueOrThrow({ where: { id } });
    expect(again.processedAt).toEqual(first.processedAt);
  });

  it('lets only one of two concurrent handlers process the item (atomic claim)', async () => {
    const id = await upload(tenantB, 'image/jpeg', samples.jpegGps);
    const attempt = { retryCount: 0, retryLimit: 3 };
    const results = await Promise.all([
      processing.handle({ mediaId: id, tenantId: tenantB }, attempt),
      processing.handle({ mediaId: id, tenantId: tenantB }, attempt),
    ]);
    expect(results.map((result) => result.outcome).sort()).toEqual(['ready', 'skipped']);
    expect((await db.owner.exerciseMedia.findUniqueOrThrow({ where: { id } })).status).toBe(
      'READY',
    );
  });

  it('does not claim a tenant item for a payload of a different tenant (RLS and the filter)', async () => {
    const id = await upload(tenantA, 'image/png', samples.smallPng);
    const output = await processing.handle(
      { mediaId: id, tenantId: tenantB },
      { retryCount: 0, retryLimit: 3 },
    );
    expect(output).toEqual({ mediaId: id, outcome: 'skipped', reason: 'missing' });
    expect((await db.owner.exerciseMedia.findUniqueOrThrow({ where: { id } })).status).toBe(
      'PENDING',
    );
    await db.owner.exerciseMedia.update({ where: { id }, data: { deletedAt: new Date() } });
  });

  it('releases a claim only with the claim time of the run, also after the sha256 write (R-A4)', async () => {
    const { MediaRowStore } = await import('../../src/media/processing/media-row-store.js');
    const rows = moduleRef.get(MediaRowStore);
    const id = await upload(tenantA, 'image/png', samples.smallPng);
    const ref = { mediaId: id, tenantId: tenantA };
    const lease = new Date(Date.now() - 1000);
    expect(await rows.claim(ref, lease, 15)).toBe(true);
    expect(await rows.recordSha(ref, 'a'.repeat(64), lease)).toBe(true);
    // A different claim time (a different run) does not release the item.
    expect(await rows.release(ref, new Date(lease.getTime() + 1))).toBe(false);
    expect(await rows.release(ref, lease)).toBe(true);
    const row = await db.owner.exerciseMedia.findUniqueOrThrow({ where: { id } });
    expect(row.status).toBe('PENDING');
    await db.owner.exerciseMedia.update({ where: { id }, data: { deletedAt: new Date() } });
  });

  it('does not write READY for an item that the API deleted during the processing', async () => {
    const { MediaRowStore } = await import('../../src/media/processing/media-row-store.js');
    const rows = moduleRef.get(MediaRowStore);
    const id = await upload(tenantB, 'image/png', samples.smallPng);
    const ref = { mediaId: id, tenantId: tenantB };
    const lease = new Date(Date.now() - 1000);
    expect(await rows.claim(ref, lease, 15)).toBe(true);
    await db.owner.exerciseMedia.update({
      where: { id },
      data: { deletedAt: new Date(), rawKey: null },
    });
    const written = await rows.markReady(ref, {
      kind: 'IMAGE',
      variants: {},
      bytes: 1,
      durationSec: null,
      sha256: 'b'.repeat(64),
      processedAt: new Date(),
    });
    expect(written).toBe(false);
    expect((await mediaRow(id))!.status).toBe('PROCESSING');
    // The delete changed updatedAt: the claim time no longer matches, the delete condition does.
    expect(await rows.release(ref, lease)).toBe(false);
    expect(await rows.releaseDeleted(ref)).toBe(true);
    expect((await mediaRow(id))!.status).toBe('PENDING');
  });

  it('media.sweep-pending sends media.process for an old PENDING item and a stale PROCESSING item', async () => {
    const old = new Date(Date.now() - 2 * 3600 * 1000);
    const pendingId = await upload(tenantA, 'image/png', samples.smallPng, { createdAt: old });
    const staleId = await upload(null, 'image/webp', samples.repdbWebp, { source: 'repdb-free' });
    await db.owner.exerciseMedia.update({
      where: { id: staleId },
      data: { status: 'PROCESSING', updatedAt: old },
    });
    const youngId = await upload(tenantB, 'image/png', samples.smallPng);

    const jobId = await jobs.trigger('media.sweep-pending', 'int-sweep-1');
    expect(jobId).toEqual(expect.any(String));
    expect((await settled(pendingId)).status).toBe('READY');
    expect((await settled(staleId)).status).toBe('READY');
    // The young item is still in the upload time: the sweep leaves it alone.
    expect(
      (await db.owner.exerciseMedia.findUniqueOrThrow({ where: { id: youngId } })).status,
    ).toBe('PENDING');
    await db.owner.exerciseMedia.update({
      where: { id: youngId },
      data: { deletedAt: new Date() },
    });
  });

  it('media.purge-raw deletes the raw original after the retention and clears rawKey', async () => {
    const id = await upload(tenantB, 'image/png', samples.smallPng);
    await send(id, tenantB);
    const row = await settled(id);
    const rawKey = row.rawKey!;
    expect(await storage.headObject('raw', rawKey)).not.toBeNull();
    await db.owner.exerciseMedia.update({
      where: { id },
      data: { processedAt: new Date(Date.now() - 31 * DAY_MS) },
    });
    await jobs.trigger('media.purge-raw', 'int-raw-1');
    await waitFor(async () => {
      const current = await db.owner.exerciseMedia.findUniqueOrThrow({ where: { id } });
      return current.rawKey === null ? true : undefined;
    }, 'rawKey is cleared');
    expect(await storage.headObject('raw', rawKey)).toBeNull();
  });

  it('media.purge-deleted keeps the public objects while a different item has the same sha256', async () => {
    // A file that no other test uploads. The same file for two tenants gives the same public objects.
    const unique = await sharp({
      create: { width: 300, height: 300, channels: 3, background: '#123456' },
    })
      .png()
      .toBuffer();
    const aId = await upload(tenantA, 'image/png', unique);
    const bId = await upload(tenantB, 'image/png', unique);
    await send(aId, tenantA);
    await send(bId, tenantB);
    const a = await settled(aId);
    await settled(bId);
    const thumbKey = (a.variants as StoredMediaVariants).thumb!.key;
    const fullKey = (a.variants as StoredMediaVariants).full!.key;
    const longAgo = new Date(Date.now() - 31 * DAY_MS);

    await db.owner.exerciseMedia.update({ where: { id: aId }, data: { deletedAt: longAgo } });
    await jobs.trigger('media.purge-deleted', 'int-deleted-1');
    await waitFor(async () => {
      const gone = await db.owner.exerciseMedia.findUnique({ where: { id: aId } });
      return gone === null ? true : undefined;
    }, 'item A is hard-deleted');
    expect(await storage.headObject('public', thumbKey)).not.toBeNull();

    await db.owner.exerciseMedia.update({ where: { id: bId }, data: { deletedAt: longAgo } });
    await jobs.trigger('media.purge-deleted', 'int-deleted-2');
    await waitFor(async () => {
      const gone = await db.owner.exerciseMedia.findUnique({ where: { id: bId } });
      return gone === null ? true : undefined;
    }, 'item B is hard-deleted');
    expect(await storage.headObject('public', thumbKey)).toBeNull();
    expect(await storage.headObject('public', fullKey)).toBeNull();
  });

  it('media.purge-deleted keeps the objects of a deleted item that is still in its retention window', async () => {
    const unique = await sharp({
      create: { width: 300, height: 300, channels: 3, background: '#654321' },
    })
      .png()
      .toBuffer();
    const oldId = await upload(tenantA, 'image/png', unique);
    const recentId = await upload(tenantB, 'image/png', unique);
    await send(oldId, tenantA);
    await send(recentId, tenantB);
    const old = await settled(oldId);
    await settled(recentId);
    const thumbKey = (old.variants as StoredMediaVariants).thumb!.key;
    await db.owner.exerciseMedia.update({
      where: { id: oldId },
      data: { deletedAt: new Date(Date.now() - 31 * DAY_MS) },
    });
    await db.owner.exerciseMedia.update({
      where: { id: recentId },
      data: { deletedAt: new Date(Date.now() - 2 * DAY_MS) },
    });
    await jobs.trigger('media.purge-deleted', 'int-deleted-3');
    await waitFor(async () => {
      const gone = await db.owner.exerciseMedia.findUnique({ where: { id: oldId } });
      return gone === null ? true : undefined;
    }, 'the old item is hard-deleted');
    expect(await storage.headObject('public', thumbKey)).not.toBeNull();
    expect(await db.owner.exerciseMedia.findUnique({ where: { id: recentId } })).not.toBeNull();
  });

  it('media.sweep-pending marks a PENDING item with no upload FAILED after the signed URL time (R-A3)', async () => {
    const minutesAgo = (minutes: number) => new Date(Date.now() - minutes * 60_000);
    // Patch 2 defaults: TTL 15 min + 5 min of grace = MEDIA_PENDING_SWEEP_AFTER_MINUTES (20) < 25 min.
    const missingId = await upload(tenantB, 'image/png', samples.smallPng, {
      createdAt: minutesAgo(25),
      noObject: true,
    });
    const uploadedId = await upload(tenantB, 'image/png', samples.smallPng, {
      createdAt: minutesAgo(25),
    });
    const uploadingId = await upload(tenantB, 'image/png', samples.smallPng, {
      createdAt: minutesAgo(18),
    });
    const youngId = await upload(tenantB, 'image/png', samples.smallPng, {
      createdAt: minutesAgo(10),
      noObject: true,
    });
    await jobs.trigger('media.sweep-pending', 'int-sweep-missing');
    const failed = await waitFor(async () => {
      const row = await mediaRow(missingId);
      return row?.status === 'FAILED' ? row : undefined;
    }, 'the item with no upload fails');
    expect(failed.failReason).toBe('UPLOAD_MISSING');
    expect(failed.processedAt).not.toBeNull();
    // The upload of this item arrived but no `complete` came: after 20 minutes the sweep processes it.
    expect((await settled(uploadedId)).status).toBe('READY');
    // The signed URL of these items is still valid (an upload can still run): the sweep leaves them alone.
    expect((await mediaRow(uploadingId))!.status).toBe('PENDING');
    expect((await mediaRow(youngId))!.status).toBe('PENDING');
    for (const id of [uploadingId, youngId]) {
      await db.owner.exerciseMedia.update({ where: { id }, data: { deletedAt: new Date() } });
    }
  });

  it('media.sweep-pending without a window uses the current 15-minute window (patch 2)', async () => {
    const old = new Date(Date.now() - 2 * 3600 * 1000);
    const pendingId = await upload(tenantA, 'image/png', samples.smallPng, { createdAt: old });
    const before = windowOf('quarter-hour', new Date());
    await jobs.trigger('media.sweep-pending');
    expect((await settled(pendingId)).status).toBe('READY');
    const after = windowOf('quarter-hour', new Date());
    const result = await db.ownerPool.query<{ window: string }>(
      `SELECT "data"->>'window' AS window FROM pgboss.job
        WHERE "name" = 'media.sweep-pending.tenant' AND "data"->>'tenantId' = $1
          AND "data"->>'window' NOT LIKE 'int-%'`,
      [tenantA],
    );
    expect(result.rows.length).toBeGreaterThan(0);
    for (const row of result.rows) {
      expect(row.window).toMatch(/^\d{8}T\d{2}(00|15|30|45)$/);
      expect([before, after]).toContain(row.window);
    }
  });

  it('media.purge-raw deletes the raw objects of FAILED and deleted items after the signed URL time (R-S1)', async () => {
    const old = new Date(Date.now() - 2 * 3600 * 1000);
    // FAILED one minute ago: the object of a late PUT (made after the delete of the worker).
    const failedId = await upload(tenantA, 'image/png', samples.smallPng, {
      createdAt: old,
      status: 'FAILED',
      processedAt: new Date(),
    });
    const deletedId = await upload(tenantA, 'image/png', samples.smallPng, {
      createdAt: old,
      deletedAt: new Date(),
    });
    // A signed PUT can still arrive for this row: the purge keeps its key.
    const youngId = await upload(tenantA, 'image/png', samples.smallPng, {
      deletedAt: new Date(),
    });
    const keys = await Promise.all(
      [failedId, deletedId, youngId].map(async (id) => (await mediaRow(id))!.rawKey!),
    );
    await jobs.trigger('media.purge-raw', 'int-raw-late');
    await waitFor(async () => {
      const rows = await Promise.all([failedId, deletedId].map(mediaRow));
      return rows.every((row) => row?.rawKey === null) ? true : undefined;
    }, 'the raw keys of the FAILED and deleted items are cleared');
    expect(await storage.headObject('raw', keys[0]!)).toBeNull();
    expect(await storage.headObject('raw', keys[1]!)).toBeNull();
    expect((await mediaRow(youngId))!.rawKey).toBe(keys[2]);
  });

  it('media.purge-deleted hard-deletes a deleted item that never became READY with no 30-day wait (R-S1)', async () => {
    const old = new Date(Date.now() - 2 * 3600 * 1000);
    const yesterday = new Date(Date.now() - DAY_MS);
    const pendingId = await upload(tenantB, 'image/png', samples.smallPng, {
      createdAt: old,
      deletedAt: yesterday,
    });
    const failedId = await upload(tenantB, 'image/png', samples.smallPng, {
      createdAt: old,
      deletedAt: yesterday,
      status: 'FAILED',
      processedAt: old,
    });
    // A READY item keeps its 30 days (offline devices can still show it).
    const readyId = await upload(tenantB, 'image/png', samples.smallPng, {
      createdAt: old,
      deletedAt: yesterday,
      status: 'READY',
      processedAt: old,
    });
    // A signed PUT can still arrive for this row.
    const youngId = await upload(tenantB, 'image/png', samples.smallPng, { deletedAt: yesterday });
    const pendingKey = (await mediaRow(pendingId))!.rawKey!;
    await jobs.trigger('media.purge-deleted', 'int-deleted-never-ready');
    await waitFor(async () => {
      const rows = await Promise.all([pendingId, failedId].map(mediaRow));
      return rows.every((row) => row === null) ? true : undefined;
    }, 'the deleted items that never became READY are hard-deleted');
    expect(await storage.headObject('raw', pendingKey)).toBeNull();
    expect(await mediaRow(readyId)).not.toBeNull();
    expect(await mediaRow(youngId)).not.toBeNull();
  });

  it('media.purge-deleted deletes the object of a late PUT by the rebuilt key when rawKey is null', async () => {
    const old = new Date(Date.now() - 2 * 3600 * 1000);
    const yesterday = new Date(Date.now() - DAY_MS);
    // The API deleted the raw object and cleared rawKey. A late signed PUT made the object again.
    const pendingId = await upload(tenantA, 'image/png', samples.smallPng, {
      createdAt: old,
      deletedAt: yesterday,
    });
    // The worker stopped during the processing of this deleted item (stale claim).
    const processingId = await upload(tenantA, 'video/mp4', samples.longMp4, {
      createdAt: old,
      deletedAt: yesterday,
      status: 'PROCESSING',
    });
    const keys = [
      rawMediaKey(tenantA, pendingId, 'image/png'),
      rawMediaKey(tenantA, processingId, 'video/mp4'),
    ];
    for (const id of [pendingId, processingId]) {
      await db.owner.exerciseMedia.update({
        where: { id },
        data: { rawKey: null, updatedAt: old },
      });
    }
    expect(await storage.headObject('raw', keys[0]!)).not.toBeNull();
    await jobs.trigger('media.purge-deleted', 'int-deleted-rebuilt-key');
    await waitFor(async () => {
      const rows = await Promise.all([pendingId, processingId].map(mediaRow));
      return rows.every((row) => row === null) ? true : undefined;
    }, 'the deleted items are hard-deleted');
    expect(await storage.headObject('raw', keys[0]!)).toBeNull();
    expect(await storage.headObject('raw', keys[1]!)).toBeNull();
  });

  it('media.purge-deleted waits for the sha256 lock and keeps the objects that a new item uses (R-A7)', async () => {
    const unique = await sharp({
      create: { width: 300, height: 300, channels: 3, background: '#0a0b0c' },
    })
      .png()
      .toBuffer();
    const oldId = await upload(tenantA, 'image/png', unique);
    await send(oldId, tenantA);
    const old = await settled(oldId);
    const sha = old.sha256!;
    const thumbKey = (old.variants as StoredMediaVariants).thumb!.key;
    await db.owner.exerciseMedia.update({
      where: { id: oldId },
      data: { deletedAt: new Date(Date.now() - 31 * DAY_MS) },
    });

    // The transaction holds the lock of the hash, as the worker does between the sha256 write and the
    // upload of the variants. The new item becomes visible when the lock ends.
    await db.owner.$transaction(
      async (tx) => {
        await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`media-sha:${sha}`}))`;
        await jobs.trigger('media.purge-deleted', 'int-deleted-lock');
        await new Promise((resolve) => setTimeout(resolve, 2000));
        expect(await storage.headObject('public', thumbKey)).not.toBeNull();
        await tx.exerciseMedia.create({
          data: {
            tenantId: tenantB,
            exerciseId,
            kind: 'IMAGE',
            position: 0,
            status: 'PROCESSING',
            sha256: sha,
          },
        });
      },
      { timeout: 20_000 },
    );
    await waitFor(async () => ((await mediaRow(oldId)) === null ? true : undefined), 'purged');
    expect(await storage.headObject('public', thumbKey)).not.toBeNull();
  });

  it('stops pg-boss when the context closes (drain)', async () => {
    await moduleRef.close();
    closed = true;
    expect(jobs.state).toBe('stopped');
  });
});
