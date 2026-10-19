import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createTestApp, createTestDatabase, insertClient, registerTrainer } from './harness';
import type { TestApp, TestDatabase, TrainerSession } from './harness';

const PIN = '123456';
const TERMS = '2026-10';
const SHA = 'c'.repeat(64);
const ANY_ID = '6f1c2e3a-5b7d-4c8e-9f0a-1b2c3d4e5f61';

const auth = (token: string) => ({ Authorization: `Bearer ${token}` });

interface RouteLayer {
  route?: { path: string; methods: Record<string, boolean> };
}

/** The media paths of patch 2: they must answer 503 MEDIA_DISABLED when the media is off. */
function isMediaPath(path: string): boolean {
  return /(^|\/)media(\/|$)/.test(path) || path === '/v1/tenant/storage';
}

/** A request path for a route pattern: a UUID for each parameter, a key for each wildcard. */
function concrete(pattern: string): string {
  return pattern
    .replace(/\*[A-Za-z]+/g, 'ex/aa/thumb.webp')
    .replace(/:[A-Za-z]+/g, ANY_ID)
    .replace(/[{}]/g, '');
}

/**
 * Patch 2 (section 16.5): `MEDIA_ENABLED=false` for the preview apps. The API starts without the S3
 * settings, every media route answers 503 `MEDIA_DISABLED`, and the sheets show `media: []`.
 */
describe('MEDIA_ENABLED=false (patch 2, preview apps)', () => {
  let db: TestDatabase;
  let app: TestApp;
  let trainer: TrainerSession;
  let adminToken: string;

  beforeAll(async () => {
    db = await createTestDatabase();
    // MEDIA_STORAGE=s3 with no S3 setting: the configuration accepts it, and no S3 client is created.
    app = await createTestApp(db, { env: { MEDIA_ENABLED: 'false', MEDIA_STORAGE: 's3' } });
    trainer = await registerTrainer(app.http, 'media-off');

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
  });

  afterAll(async () => {
    await app.close();
    await db.drop();
  });

  /** All the routes of the HTTP server with a media path (security review: no media route stays open). */
  function mediaRoutes(): { method: string; path: string }[] {
    const express = app.app.getHttpAdapter().getInstance() as { router: { stack: RouteLayer[] } };
    return express.router.stack.flatMap((layer) => {
      const route = layer.route;
      if (!route || !isMediaPath(route.path)) return [];
      return Object.keys(route.methods)
        .filter((method) => route.methods[method])
        .map((method) => ({ method, path: route.path }));
    });
  }

  it('finds all the media routes of the API (tenant, admin library, uploads, local storage)', () => {
    const routes = mediaRoutes().map((route) => `${route.method.toUpperCase()} ${route.path}`);
    expect(routes).toEqual(
      expect.arrayContaining([
        'POST /v1/media/uploads',
        'PUT /v1/media/local/*key',
        'GET /v1/media/local/public/*key',
        'GET /v1/media/local/*key',
        'POST /v1/exercises/:id/media/uploads',
        'POST /v1/exercises/:id/media/youtube',
        'POST /v1/exercises/:id/media/:mediaId/complete',
        'GET /v1/exercises/:id/media',
        'PUT /v1/exercises/:id/media/order',
        'DELETE /v1/exercises/:id/media/:mediaId',
        'GET /v1/tenant/storage',
        'POST /v1/admin/exercise-library/:id/media/uploads',
        'POST /v1/admin/exercise-library/:id/media/youtube',
        'POST /v1/admin/exercise-library/:id/media/:mediaId/complete',
        'GET /v1/admin/exercise-library/:id/media',
        'PUT /v1/admin/exercise-library/:id/media/order',
        'DELETE /v1/admin/exercise-library/:id/media/:mediaId',
      ]),
    );
  });

  it('answers 503 MEDIA_DISABLED (Problem Details) on every media route', async () => {
    const routes = mediaRoutes();
    expect(routes.length).toBeGreaterThanOrEqual(17);
    for (const route of routes) {
      const path = concrete(route.path);
      const token = path.startsWith('/v1/admin/') ? adminToken : trainer.accessToken;
      const call = request(app.http)[route.method as 'get' | 'post' | 'put' | 'delete'](path);
      const response = await (path.startsWith('/v1/media/local/') ? call : call.set(auth(token)));
      expect({ route: `${route.method} ${route.path}`, status: response.status }).toEqual({
        route: `${route.method} ${route.path}`,
        status: 503,
      });
      expect(response.headers['content-type']).toMatch(/^application\/problem\+json/);
      expect(response.body).toMatchObject({ status: 503, code: 'MEDIA_DISABLED' });
    }
  });

  it('checks the authentication before the media switch (no answer to an anonymous caller)', async () => {
    await request(app.http).get(`/v1/exercises/${ANY_ID}/media`).expect(401);
    await request(app.http).post('/v1/media/uploads').send({}).expect(401);
  });

  it('keeps the exercise routes that are not media routes', async () => {
    await request(app.http).get('/v1/exercises').set(auth(trainer.accessToken)).expect(200);
  });

  it('gives media: [] for each exercise of the link sheet and of the trainer sheet', async () => {
    const exerciseId = (
      await db.owner.exercise.create({ data: { tenantId: null, name: 'Agachamento (mídia off)' } })
    ).id;
    // A READY platform item: with the media on, the client would see it.
    await db.owner.exerciseMedia.create({
      data: {
        tenantId: null,
        exerciseId,
        kind: 'IMAGE',
        status: 'READY',
        position: 0,
        sha256: SHA,
        variants: {
          thumb: { key: `ex/${SHA}/thumb.webp`, width: 320, height: 320, bytes: 100 },
          full: { key: `ex/${SHA}/full.webp`, width: 960, height: 960, bytes: 400 },
        },
        bytes: 500,
      },
    });
    const clientId = (await insertClient(db, trainer.tenantId, trainer.userId)).id;
    const sheet = await db.owner.workoutSheet.create({
      data: {
        tenantId: trainer.tenantId,
        clientId,
        trainerId: trainer.userId,
        name: 'Ficha sem mídia',
        status: 'ACTIVE',
        activatedAt: new Date(Date.now() - 3600_000),
        workouts: {
          create: [
            {
              tenantId: trainer.tenantId,
              name: 'Treino A',
              order: 0,
              items: {
                create: [{ tenantId: trainer.tenantId, exerciseId, order: 0, sets: 3, reps: '10' }],
              },
            },
          ],
        },
      },
    });

    const trainerView = await request(app.http)
      .get(`/v1/sheets/${sheet.id}/full`)
      .set(auth(trainer.accessToken))
      .expect(200);
    expect(trainerView.body.exercises).toHaveLength(1);
    expect(trainerView.body.exercises[0].media).toEqual([]);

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
    const clientView = await request(app.http).get('/v1/link/sheet').set(auth(session)).expect(200);
    const exercises = clientView.body.sheet.exercises as { id: string; media: unknown[] }[];
    expect(exercises.find((exercise) => exercise.id === exerciseId)!.media).toEqual([]);
  });

  it('P2-A8: gives the posture rows without photo URLs and marks them, in the reads and the LGPD export', async () => {
    const clientId = (await insertClient(db, trainer.tenantId, trainer.userId)).id;
    const assessment = await db.owner.assessment.create({
      data: {
        tenantId: trainer.tenantId,
        clientId,
        trainerId: trainer.userId,
        type: 'POSTURE',
        performedAt: new Date('2026-10-01T12:00:00.000Z'),
      },
    });
    await db.owner.postureAssessment.create({
      data: {
        assessmentId: assessment.id,
        tenantId: trainer.tenantId,
        checklistVersion: 1,
        findings: [],
        photoKeys: [`tenants/${trainer.tenantId}/POSTURE_PHOTO/${ANY_ID}.jpg`],
      },
    });
    const expected = { id: assessment.id, type: 'POSTURE', photos: [], photosUnavailable: true };

    const one = await request(app.http)
      .get(`/v1/assessments/${assessment.id}`)
      .set(auth(trainer.accessToken))
      .expect(200);
    expect(one.body).toMatchObject(expected);
    const list = await request(app.http)
      .get(`/v1/clients/${clientId}/assessments`)
      .set(auth(trainer.accessToken))
      .expect(200);
    expect(list.body.items).toEqual([expect.objectContaining(expected)]);
    const exported = await request(app.http)
      .get(`/v1/clients/${clientId}/export`)
      .set(auth(trainer.accessToken))
      .expect(200);
    expect(exported.body.assessments).toEqual([expect.objectContaining(expected)]);
  });
});
