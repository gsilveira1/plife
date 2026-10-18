import { mkdtemp, rm, stat } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { STORAGE_QUOTA_BYTES_BY_PLAN } from '@personallife/contracts';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { mediaProcessJobKeys } from '../../src/jobs/job-definitions';
import { createTestApp, createTestDatabase, insertClient, registerTrainer } from './harness';
import type { TestApp, TestDatabase, TrainerSession } from './harness';

const PIN = '123456';
const TERMS = '2026-10';
const SHA = 'b'.repeat(64);
const YOUTUBE = (n: number) => `https://youtu.be/${`video${n}`.padEnd(11, 'x').slice(0, 11)}`;

const auth = (token: string) => ({ Authorization: `Bearer ${token}` });

interface MediaItem {
  id: string;
  tenantId: string | null;
  owner: 'TENANT' | 'PLATFORM';
  status: string;
  position: number;
  youtubeId: string | null;
}

/**
 * Patch 1 (section 15.6, 15.7): the routes of the exercise media, RN36 to RN42, the quota, RLS between
 * tenants, the platform media of the admin console, and the RN38 list of the sheet routes.
 */
describe('exercise media API (patch 1)', () => {
  let db: TestDatabase;
  let app: TestApp;
  let mediaDir: string;
  let trainerA: TrainerSession;
  let trainerB: TrainerSession;
  let adminToken: string;
  let platformExercise: string;
  let otherPlatformExercise: string;
  let exerciseOfB: string;

  beforeAll(async () => {
    db = await createTestDatabase();
    // The deploy step of pg-boss (the migration role is the owner of the test database here).
    const { installJobsSchema } = await import('../../src/jobs/jobs-schema.js');
    await installJobsSchema(db.ownerUrl);
    mediaDir = await mkdtemp(path.join(tmpdir(), 'pl-exercise-media-'));
    app = await createTestApp(db, {
      env: { MEDIA_STORAGE: 'local', MEDIA_LOCAL_DIR: mediaDir },
      modules: async () => [
        (await import('../../src/exercise-media/exercise-media.module.js')).ExerciseMediaModule,
      ],
    });
    trainerA = await registerTrainer(app.http, 'media-a');
    trainerB = await registerTrainer(app.http, 'media-b');

    const { TokenService } = await import('../../src/auth/token.service.js');
    const admin = await db.owner.user.findFirstOrThrow({ where: { email: 'admin@test.local' } });
    const role = await db.owner.role.findFirstOrThrow({
      where: { tenantId: null, key: 'PLATFORM_ADMIN' },
    });
    adminToken = (
      await app.app
        .get(TokenService)
        .signAccessToken({ sub: admin.id, tenantId: null, roleIds: [role.id] })
    ).token;

    platformExercise = (
      await db.owner.exercise.create({ data: { tenantId: null, name: 'Remada curvada (mídia)' } })
    ).id;
    otherPlatformExercise = (
      await db.owner.exercise.create({ data: { tenantId: null, name: 'Supino (mídia)' } })
    ).id;
    exerciseOfB = (
      await db.owner.exercise.create({ data: { tenantId: trainerB.tenantId, name: 'Do B' } })
    ).id;
  });

  afterAll(async () => {
    await app.close();
    await db.drop();
    await rm(mediaDir, { recursive: true, force: true });
  });

  const media = (exerciseId: string, suffix = '') => `/v1/exercises/${exerciseId}/media${suffix}`;

  async function newPlatformExercise(name: string): Promise<string> {
    return (await db.owner.exercise.create({ data: { tenantId: null, name } })).id;
  }

  function addYoutube(
    token: string,
    exerciseId: string,
    n: number,
    base = '/v1/exercises',
  ): request.Test {
    return request(app.http)
      .post(`${base}/${exerciseId}/media/youtube`)
      .set(auth(token))
      .send({ url: YOUTUBE(n), rightsConfirmed: true });
  }

  function requestUpload(
    token: string,
    exerciseId: string,
    sizeBytes: number,
    base = '/v1/exercises',
  ): request.Test {
    return request(app.http)
      .post(`${base}/${exerciseId}/media/uploads`)
      .set(auth(token))
      .send({ contentType: 'image/jpeg', sizeBytes, rightsConfirmed: true });
  }

  /** PUTs the bytes to the signed URL of the local storage. */
  async function putFile(uploadUrl: string, bytes: number): Promise<void> {
    const url = new URL(uploadUrl);
    await request(app.http)
      .put(`${url.pathname}${url.search}`)
      .set('content-type', 'image/jpeg')
      .send(Buffer.alloc(bytes, 1))
      .expect(200);
  }

  async function jobsOf(mediaId: string): Promise<{ id: string; data: unknown }[]> {
    const result = await db.ownerPool.query<{ id: string; data: unknown }>(
      `SELECT "id"::text AS id, "data" FROM pgboss.job WHERE "name" = 'media.process' AND "data"->>'mediaId' = $1`,
      [mediaId],
    );
    return result.rows;
  }

  async function insertReadyImage(
    tenantId: string | null,
    exerciseId: string,
    overrides: { bytes?: number; position?: number; status?: 'READY' | 'FAILED' } = {},
  ): Promise<string> {
    const row = await db.owner.exerciseMedia.create({
      data: {
        tenantId,
        exerciseId,
        kind: 'IMAGE',
        status: overrides.status ?? 'READY',
        position: overrides.position ?? 0,
        sha256: SHA,
        variants: {
          thumb: { key: `ex/${SHA}/thumb.webp`, width: 320, height: 320, bytes: 100 },
          full: { key: `ex/${SHA}/full.webp`, width: 960, height: 960, bytes: 400 },
        },
        bytes: overrides.bytes ?? 500,
        caption: 'Posição inicial',
      },
    });
    return row.id;
  }

  async function listOf(token: string, exerciseId: string) {
    const response = await request(app.http).get(media(exerciseId)).set(auth(token)).expect(200);
    return response.body as {
      tenant: MediaItem[];
      platform: MediaItem[];
      visibleOwner: 'TENANT' | 'PLATFORM' | null;
    };
  }

  // -------------------------------------------------------------------------
  // Upload and confirm
  // -------------------------------------------------------------------------

  it('upload: creates a PENDING item, the file goes to the raw bucket, and complete enqueues exactly once', async () => {
    const exerciseId = await newPlatformExercise('Upload feliz');
    const created = await requestUpload(trainerA.accessToken, exerciseId, 1000).expect(201);
    const mediaId: string = created.body.mediaId;
    expect(created.body.uploadUrl).toContain(
      `/v1/media/local/exercise-media/tenants/${trainerA.tenantId}/${mediaId}.jpg`,
    );
    const row = await db.owner.exerciseMedia.findUniqueOrThrow({ where: { id: mediaId } });
    expect(row).toMatchObject({
      tenantId: trainerA.tenantId,
      status: 'PENDING',
      kind: 'IMAGE',
      bytes: 1000,
      createdById: trainerA.userId,
    });

    await putFile(created.body.uploadUrl, 1000);
    const first = await request(app.http)
      .post(media(exerciseId, `/${mediaId}/complete`))
      .set(auth(trainerA.accessToken))
      .expect(202);
    expect(first.body.status).toBe('PENDING');
    await request(app.http)
      .post(media(exerciseId, `/${mediaId}/complete`))
      .set(auth(trainerA.accessToken))
      .expect(202);

    const jobs = await jobsOf(mediaId);
    expect(jobs).toHaveLength(1);
    expect(jobs[0]!.id).toBe(mediaProcessJobKeys(mediaId).id);
    expect(jobs[0]!.data).toEqual({ mediaId, tenantId: trainerA.tenantId });
    const audit = await db.owner.auditLog.count({
      where: { action: 'exercise-media.upload', targetId: mediaId },
    });
    expect(audit).toBe(1);
  });

  it('complete: 409 when the file is not in the storage, and nothing is enqueued', async () => {
    const exerciseId = await newPlatformExercise('Sem arquivo');
    const created = await requestUpload(trainerA.accessToken, exerciseId, 10).expect(201);
    const response = await request(app.http)
      .post(media(exerciseId, `/${created.body.mediaId}/complete`))
      .set(auth(trainerA.accessToken))
      .expect(409);
    expect(response.body.reason).toBe('UPLOAD_MISSING');
    expect(response.headers['content-type']).toMatch(/application\/problem\+json/);
    expect(await jobsOf(created.body.mediaId)).toHaveLength(0);
  });

  it('complete: 400 and FAILED (TOO_LARGE) when the file is larger than declared', async () => {
    const exerciseId = await newPlatformExercise('Arquivo maior');
    const created = await requestUpload(trainerA.accessToken, exerciseId, 100).expect(201);
    await putFile(created.body.uploadUrl, 200);
    const response = await request(app.http)
      .post(media(exerciseId, `/${created.body.mediaId}/complete`))
      .set(auth(trainerA.accessToken))
      .expect(400);
    expect(response.body.code).toBe('VALIDATION_FAILED');
    const row = await db.owner.exerciseMedia.findUniqueOrThrow({
      where: { id: created.body.mediaId },
    });
    expect(row).toMatchObject({ status: 'FAILED', failReason: 'TOO_LARGE', bytes: 0 });
    expect(await jobsOf(created.body.mediaId)).toHaveLength(0);
  });

  it('R-S1: delete of an item that is not READY deletes its raw object at once and clears the raw key', async () => {
    const exerciseId = await newPlatformExercise('Apagar original');
    const created = await requestUpload(trainerA.accessToken, exerciseId, 1000).expect(201);
    const mediaId: string = created.body.mediaId;
    await putFile(created.body.uploadUrl, 1000);
    const { rawKey } = await db.owner.exerciseMedia.findUniqueOrThrow({ where: { id: mediaId } });
    const file = path.join(mediaDir, ...rawKey!.split('/'));
    await expect(stat(file)).resolves.toBeTruthy();

    await request(app.http)
      .delete(media(exerciseId, `/${mediaId}`))
      .set(auth(trainerA.accessToken))
      .expect(204);

    await expect(stat(file)).rejects.toMatchObject({ code: 'ENOENT' });
    const row = await db.owner.exerciseMedia.findUniqueOrThrow({ where: { id: mediaId } });
    expect(row.deletedAt).not.toBeNull();
    expect(row.rawKey).toBeNull();
  });

  it('R-S3: a tenant has a maximum of 10 items in PENDING or PROCESSING (409 MEDIA_LIMIT_REACHED, IN_FLIGHT)', async () => {
    const busy = await registerTrainer(app.http, 'media-in-flight');
    const first = await newPlatformExercise('Em processamento 1');
    const second = await newPlatformExercise('Em processamento 2');
    const third = await newPlatformExercise('Em processamento 3');
    const ids: string[] = [];
    for (let i = 0; i < 10; i += 1) {
      const created = await requestUpload(busy.accessToken, i < 6 ? first : second, 10).expect(201);
      ids.push(created.body.mediaId);
    }
    // A FAILED item and a READY item do not count.
    await insertReadyImage(busy.tenantId, third, { status: 'FAILED', bytes: 0 });
    await insertReadyImage(busy.tenantId, third, { position: 1 });

    const refused = await requestUpload(busy.accessToken, third, 10).expect(409);
    expect(refused.body.code).toBe('MEDIA_LIMIT_REACHED');
    expect(refused.body.reason).toBe('IN_FLIGHT');
    expect(refused.body.limit).toBe(10);
    // YouTube items are READY at once and need no worker.
    await addYoutube(busy.accessToken, third, 90).expect(201);

    // The PROCESSING state also counts; a deleted item frees its place (no worker time).
    await db.owner.exerciseMedia.update({ where: { id: ids[0]! }, data: { status: 'PROCESSING' } });
    await request(app.http)
      .delete(media(second, `/${ids[9]!}`))
      .set(auth(busy.accessToken))
      .expect(204);
    await requestUpload(busy.accessToken, third, 10).expect(201);
    await requestUpload(busy.accessToken, third, 10).expect(409);
  });

  it('upload: RN40 and RN42 refusals are validation errors', async () => {
    const tooLarge = await request(app.http)
      .post(media(platformExercise, '/uploads'))
      .set(auth(trainerA.accessToken))
      .send({ contentType: 'image/png', sizeBytes: 10 * 1024 * 1024 + 1, rightsConfirmed: true })
      .expect(400);
    expect(tooLarge.body.code).toBe('VALIDATION_FAILED');
    await request(app.http)
      .post(media(platformExercise, '/uploads'))
      .set(auth(trainerA.accessToken))
      .send({ contentType: 'image/png', sizeBytes: 10, rightsConfirmed: false })
      .expect(400);
    await request(app.http)
      .post(media(platformExercise, '/uploads'))
      .set(auth(trainerA.accessToken))
      .send({ contentType: 'application/pdf', sizeBytes: 10, rightsConfirmed: true })
      .expect(400);
  });

  // -------------------------------------------------------------------------
  // YouTube, RN36, order, delete
  // -------------------------------------------------------------------------

  it('youtube: READY at once; RN36 refuses the seventh item with 409 MEDIA_LIMIT_REACHED', async () => {
    const exerciseId = await newPlatformExercise('Seis mídias');
    for (let n = 0; n < 6; n += 1) {
      const added = await addYoutube(trainerA.accessToken, exerciseId, n).expect(201);
      expect(added.body).toMatchObject({ status: 'READY', kind: 'YOUTUBE', position: n });
    }
    const refused = await addYoutube(trainerA.accessToken, exerciseId, 7).expect(409);
    expect(refused.body.code).toBe('MEDIA_LIMIT_REACHED');
    expect(refused.body.limit).toBe(6);
    const upload = await requestUpload(trainerA.accessToken, exerciseId, 10).expect(409);
    expect(upload.body.code).toBe('MEDIA_LIMIT_REACHED');
    // The limit counts each owner: tenant B still adds media to the same platform exercise.
    await addYoutube(trainerB.accessToken, exerciseId, 1).expect(201);
  });

  it('youtube: refuses a URL that is not a YouTube video', async () => {
    await request(app.http)
      .post(media(platformExercise, '/youtube'))
      .set(auth(trainerA.accessToken))
      .send({ url: 'https://vimeo.com/123', rightsConfirmed: true })
      .expect(400);
  });

  it('order: sets positions 0..n-1 and refuses a list that is not exactly the own items', async () => {
    const exerciseId = await newPlatformExercise('Ordem');
    const ids: string[] = [];
    for (let n = 0; n < 3; n += 1) {
      ids.push((await addYoutube(trainerA.accessToken, exerciseId, n).expect(201)).body.id);
    }
    const reordered = await request(app.http)
      .put(media(exerciseId, '/order'))
      .set(auth(trainerA.accessToken))
      .send({ ids: [ids[2], ids[0], ids[1]] })
      .expect(200);
    expect(reordered.body.tenant.map((item: MediaItem) => item.id)).toEqual([
      ids[2],
      ids[0],
      ids[1],
    ]);
    expect(reordered.body.tenant.map((item: MediaItem) => item.position)).toEqual([0, 1, 2]);
    const missing = await request(app.http)
      .put(media(exerciseId, '/order'))
      .set(auth(trainerA.accessToken))
      .send({ ids: [ids[0], ids[1]] })
      .expect(400);
    expect(missing.body.code).toBe('VALIDATION_FAILED');
  });

  it('delete: soft delete; the item leaves the list; a second delete is 404', async () => {
    const exerciseId = await newPlatformExercise('Remover');
    const id: string = (await addYoutube(trainerA.accessToken, exerciseId, 1).expect(201)).body.id;
    await request(app.http)
      .delete(media(exerciseId, `/${id}`))
      .set(auth(trainerA.accessToken))
      .expect(204);
    const row = await db.owner.exerciseMedia.findUniqueOrThrow({ where: { id } });
    expect(row.deletedAt).not.toBeNull();
    expect((await listOf(trainerA.accessToken, exerciseId)).tenant).toEqual([]);
    await request(app.http)
      .delete(media(exerciseId, `/${id}`))
      .set(auth(trainerA.accessToken))
      .expect(404);
  });

  it('the exercise in the path must match the item', async () => {
    const exerciseId = await newPlatformExercise('Caminho');
    const id: string = (await addYoutube(trainerA.accessToken, exerciseId, 1).expect(201)).body.id;
    await request(app.http)
      .delete(media(otherPlatformExercise, `/${id}`))
      .set(auth(trainerA.accessToken))
      .expect(404);
  });

  // -------------------------------------------------------------------------
  // Quota
  // -------------------------------------------------------------------------

  it('quota: counts READY bytes and pending declared sizes; refuses with 409 and deletes nothing', async () => {
    const quotaTrainer = await registerTrainer(app.http, 'media-quota');
    const exerciseId = await newPlatformExercise('Cota');
    await db.owner.tenant.update({
      where: { id: quotaTrainer.tenantId },
      data: { plan: 'FREE' },
    });
    const limit = STORAGE_QUOTA_BYTES_BY_PLAN.FREE;
    await insertReadyImage(quotaTrainer.tenantId, exerciseId, { bytes: limit - 1000 });
    // A deleted item and a FAILED item do not count.
    const deleted = await insertReadyImage(quotaTrainer.tenantId, exerciseId, { bytes: 5000 });
    await db.owner.exerciseMedia.update({
      where: { id: deleted },
      data: { deletedAt: new Date() },
    });
    await insertReadyImage(quotaTrainer.tenantId, exerciseId, { bytes: 5000, status: 'FAILED' });

    await requestUpload(quotaTrainer.accessToken, exerciseId, 600).expect(201);
    const usage = await request(app.http)
      .get('/v1/tenant/storage')
      .set(auth(quotaTrainer.accessToken))
      .expect(200);
    expect(usage.body).toEqual({ usedBytes: limit - 400, limitBytes: limit, plan: 'FREE' });

    const refused = await requestUpload(quotaTrainer.accessToken, exerciseId, 401).expect(409);
    expect(refused.body.code).toBe('STORAGE_QUOTA_EXCEEDED');
    expect(refused.body).toMatchObject({ plan: 'FREE', limitBytes: limit, usedBytes: limit - 400 });
    expect(await db.owner.exerciseMedia.count({ where: { tenantId: quotaTrainer.tenantId } })).toBe(
      4,
    );
  });

  // -------------------------------------------------------------------------
  // RLS and policy between tenants
  // -------------------------------------------------------------------------

  it('RLS: the media of tenant A on a platform exercise is not visible to B and B cannot change it', async () => {
    const exerciseId = await newPlatformExercise('Isolamento');
    const id: string = (await addYoutube(trainerA.accessToken, exerciseId, 1).expect(201)).body.id;

    const seenByB = await listOf(trainerB.accessToken, exerciseId);
    expect(seenByB.tenant).toEqual([]);
    expect(seenByB.visibleOwner).toBeNull();

    await request(app.http)
      .delete(media(exerciseId, `/${id}`))
      .set(auth(trainerB.accessToken))
      .expect(404);
    await request(app.http)
      .post(media(exerciseId, `/${id}/complete`))
      .set(auth(trainerB.accessToken))
      .expect(404);
    await request(app.http)
      .put(media(exerciseId, '/order'))
      .set(auth(trainerB.accessToken))
      .send({ ids: [id] })
      .expect(400);
    const row = await db.owner.exerciseMedia.findUniqueOrThrow({ where: { id } });
    expect(row.deletedAt).toBeNull();
    expect(row.position).toBe(0);
  });

  it('a tenant cannot add media to the exercise of another tenant (404)', async () => {
    await addYoutube(trainerA.accessToken, exerciseOfB, 1).expect(404);
    await requestUpload(trainerA.accessToken, exerciseOfB, 10).expect(404);
    await request(app.http).get(media(exerciseOfB)).set(auth(trainerA.accessToken)).expect(404);
  });

  it('a tenant cannot change a platform item (403)', async () => {
    const exerciseId = await newPlatformExercise('Plataforma protegida');
    const platformMedia = await insertReadyImage(null, exerciseId);
    const refused = await request(app.http)
      .delete(media(exerciseId, `/${platformMedia}`))
      .set(auth(trainerA.accessToken))
      .expect(403);
    expect(refused.body.code).toBe('FORBIDDEN');
  });

  // -------------------------------------------------------------------------
  // Admin console: platform media
  // -------------------------------------------------------------------------

  it('admin: platform media is written with tenantId null and is visible to all tenants', async () => {
    const exerciseId = await newPlatformExercise('Biblioteca com mídia');
    const base = '/v1/admin/exercise-library';
    const added = await addYoutube(adminToken, exerciseId, 3, base).expect(201);
    expect(added.body).toMatchObject({ owner: 'PLATFORM', tenantId: null, status: 'READY' });

    const upload = await requestUpload(adminToken, exerciseId, 50, base).expect(201);
    expect(upload.body.uploadUrl).toContain(
      `/v1/media/local/exercise-media/platform/${upload.body.mediaId}.jpg`,
    );
    await putFile(upload.body.uploadUrl, 50);
    await request(app.http)
      .post(`${base}/${exerciseId}/media/${upload.body.mediaId}/complete`)
      .set(auth(adminToken))
      .expect(202);
    const jobs = await jobsOf(upload.body.mediaId);
    expect(jobs).toHaveLength(1);
    expect(jobs[0]!.data).toEqual({ mediaId: upload.body.mediaId, tenantId: null });

    for (const trainer of [trainerA, trainerB]) {
      const list = await listOf(trainer.accessToken, exerciseId);
      expect(list.platform.map((item) => item.id)).toContain(added.body.id);
      expect(list.visibleOwner).toBe('PLATFORM');
    }
    const adminList = await request(app.http)
      .get(`${base}/${exerciseId}/media`)
      .set(auth(adminToken))
      .expect(200);
    expect(adminList.body.tenant).toEqual([]);
    expect(adminList.body.platform).toHaveLength(2);
    expect(
      await db.owner.auditLog.count({ where: { action: 'admin.exercise-media.youtube' } }),
    ).toBeGreaterThan(0);

    await request(app.http)
      .delete(`${base}/${exerciseId}/media/${added.body.id}`)
      .set(auth(adminToken))
      .expect(204);
  });

  it('admin: a tenant exercise and a tenant item are not reachable from the admin routes', async () => {
    const base = '/v1/admin/exercise-library';
    await addYoutube(adminToken, exerciseOfB, 1, base).expect(404);
    const tenantItem: string = (await addYoutube(trainerB.accessToken, exerciseOfB, 2).expect(201))
      .body.id;
    await request(app.http)
      .delete(`${base}/${exerciseOfB}/media/${tenantItem}`)
      .set(auth(adminToken))
      .expect(404);
    await request(app.http)
      .post(`${base}/${exerciseOfB}/media/youtube`)
      .set(auth(trainerA.accessToken))
      .send({ url: YOUTUBE(1), rightsConfirmed: true })
      .expect(403);
  });

  // -------------------------------------------------------------------------
  // Sheet routes (RN38, RN41)
  // -------------------------------------------------------------------------

  async function sheetWith(trainer: TrainerSession, exerciseIds: string[], status = 'ACTIVE') {
    const clientId = (await insertClient(db, trainer.tenantId, trainer.userId)).id;
    const sheet = await db.owner.workoutSheet.create({
      data: {
        tenantId: trainer.tenantId,
        clientId,
        trainerId: trainer.userId,
        name: 'Ficha com mídia',
        status: status as 'ACTIVE' | 'ARCHIVED',
        activatedAt: new Date(Date.now() - 3600_000),
        archivedAt: status === 'ARCHIVED' ? new Date() : null,
        workouts: {
          create: [
            {
              tenantId: trainer.tenantId,
              name: 'Treino A',
              order: 0,
              items: {
                create: exerciseIds.map((exerciseId, order) => ({
                  tenantId: trainer.tenantId,
                  exerciseId,
                  order,
                  sets: 3,
                  reps: '10',
                })),
              },
            },
          ],
        },
      },
    });
    return { clientId, sheetId: sheet.id };
  }

  async function linkSessionOf(trainer: TrainerSession, clientId: string): Promise<string> {
    const created = await request(app.http)
      .post(`/v1/clients/${clientId}/link`)
      .set(auth(trainer.accessToken))
      .expect(201);
    const token = String(created.body.url).split('/l/')[1]!;
    await request(app.http)
      .put(`/v1/clients/${clientId}/pin`)
      .set(auth(trainer.accessToken))
      .send({ pin: PIN })
      .expect(204);
    const unlocked = await request(app.http)
      .post('/v1/link/unlock')
      .send({ token, pin: PIN })
      .expect(200);
    const session: string = unlocked.body.sessionToken;
    if (unlocked.body.consentRequired) {
      await request(app.http)
        .post('/v1/link/consent')
        .set(auth(session))
        .send({ accepted: true, termsVersion: TERMS, healthDataConsent: true })
        .expect(204);
    }
    return session;
  }

  type SheetExercise = {
    id: string;
    media: { id: string; youtubeId: string | null; variants: unknown; attribution: unknown }[];
  };
  const exerciseIn = (body: { sheet: { exercises: SheetExercise[] } }, id: string) =>
    body.sheet.exercises.find((exercise) => exercise.id === id)!;

  it('link sheet: platform media when the tenant has none, tenant media when it exists, never mixed; B never sees A', async () => {
    const withPlatform = await newPlatformExercise('Ficha plataforma');
    const plain = await newPlatformExercise('Ficha sem mídia');
    const platformImage = await insertReadyImage(null, withPlatform);
    // A PENDING item of the tenant is not shown and does not hide the platform list.
    await requestUpload(trainerA.accessToken, withPlatform, 10).expect(201);

    const sheetA = await sheetWith(trainerA, [withPlatform, plain]);
    const sessionA = await linkSessionOf(trainerA, sheetA.clientId);
    const first = await request(app.http).get('/v1/link/sheet').set(auth(sessionA)).expect(200);
    const platformList = exerciseIn(first.body, withPlatform).media;
    expect(platformList.map((item) => item.id)).toEqual([platformImage]);
    expect(platformList[0]!.variants).toMatchObject({
      thumb: { url: expect.stringMatching(new RegExp(`/ex/${SHA}/thumb\\.webp$`)) },
    });
    expect(exerciseIn(first.body, plain).media).toEqual([]);

    const tenantVideo: string = (
      await addYoutube(trainerA.accessToken, withPlatform, 4).expect(201)
    ).body.id;
    const second = await request(app.http).get('/v1/link/sheet').set(auth(sessionA)).expect(200);
    const tenantList = exerciseIn(second.body, withPlatform).media;
    expect(tenantList.map((item) => item.id)).toEqual([tenantVideo]);
    expect(tenantList[0]!.youtubeId).toBe(YOUTUBE(4).split('/').pop());

    // Tenant B on the same platform exercise sees only the platform media.
    const sheetB = await sheetWith(trainerB, [withPlatform]);
    const sessionB = await linkSessionOf(trainerB, sheetB.clientId);
    const ofB = await request(app.http).get('/v1/link/sheet').set(auth(sessionB)).expect(200);
    expect(exerciseIn(ofB.body, withPlatform).media.map((item) => item.id)).toEqual([
      platformImage,
    ]);
  });

  it('trainer sheet route: an archived sheet shows the current media (RN41)', async () => {
    const exerciseId = await newPlatformExercise('Ficha arquivada');
    const archived = await sheetWith(trainerA, [exerciseId], 'ARCHIVED');
    const before = await request(app.http)
      .get(`/v1/sheets/${archived.sheetId}/full`)
      .set(auth(trainerA.accessToken))
      .expect(200);
    expect(before.body.exercises[0].media).toEqual([]);
    const id: string = (await addYoutube(trainerA.accessToken, exerciseId, 5).expect(201)).body.id;
    const after = await request(app.http)
      .get(`/v1/sheets/${archived.sheetId}/full`)
      .set(auth(trainerA.accessToken))
      .expect(200);
    expect(after.body.exercises[0].media.map((item: { id: string }) => item.id)).toEqual([id]);
  });
});
