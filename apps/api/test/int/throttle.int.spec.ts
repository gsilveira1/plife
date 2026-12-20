import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createTestApp, createTestDatabase, registerTrainer } from './harness';
import type { TestApp, TestDatabase } from './harness';

describe('rate limit of the sensitive public routes', () => {
  let db: TestDatabase;
  let app: TestApp;

  beforeAll(async () => {
    db = await createTestDatabase();
    app = await createTestApp(db, {
      env: { THROTTLE_AUTH_LIMIT: '3', THROTTLE_MEDIA_UPLOAD_LIMIT: '3' },
    });
  });

  afterAll(async () => {
    await app.close();
    await db.drop();
  });

  it('answers 429 RATE_LIMITED after the limit for one IP', async () => {
    for (let i = 0; i < 3; i += 1) {
      await request(app.http)
        .post('/v1/link/unlock')
        .send({ token: 'x'.repeat(43), pin: '123456' })
        .expect(401);
    }
    const limited = await request(app.http)
      .post('/v1/link/unlock')
      .send({ token: 'x'.repeat(43), pin: '123456' })
      .expect(429);
    expect(limited.body.code).toBe('RATE_LIMITED');
    expect(limited.headers['content-type']).toMatch(/application\/problem\+json/);
    // Other routes keep the default limit.
    await request(app.http).get('/health/live').expect(200);
  });

  it('S4: limits the MFA setup and the MFA enable routes', async () => {
    const session = await registerTrainer(app.http, 'throttle-mfa');
    const auth = { Authorization: `Bearer ${session.accessToken}` };
    for (let i = 0; i < 3; i += 1) {
      await request(app.http)
        .post('/v1/auth/mfa/setup')
        .set(auth)
        .send({ password: session.password })
        .expect(200);
    }
    const setupLimited = await request(app.http).post('/v1/auth/mfa/setup').set(auth).expect(429);
    expect(setupLimited.body.code).toBe('RATE_LIMITED');
    for (let i = 0; i < 3; i += 1) {
      await request(app.http).post('/v1/auth/mfa/enable').set(auth).send({ code: '000000' });
    }
    const enableLimited = await request(app.http)
      .post('/v1/auth/mfa/enable')
      .set(auth)
      .send({ code: '000000' })
      .expect(429);
    expect(enableLimited.body.code).toBe('RATE_LIMITED');
  });

  it('patch 1: limits the exercise media upload routes', async () => {
    const session = await registerTrainer(app.http, 'throttle-media');
    const auth = { Authorization: `Bearer ${session.accessToken}` };
    const unknownExercise = '00000000-0000-4000-8000-000000000001';
    const body = { contentType: 'image/jpeg', sizeBytes: 10, rightsConfirmed: true };
    for (let i = 0; i < 3; i += 1) {
      await request(app.http)
        .post(`/v1/exercises/${unknownExercise}/media/uploads`)
        .set(auth)
        .send(body)
        .expect(404);
    }
    const limited = await request(app.http)
      .post(`/v1/exercises/${unknownExercise}/media/uploads`)
      .set(auth)
      .send(body)
      .expect(429);
    expect(limited.body.code).toBe('RATE_LIMITED');
    // The list route keeps the default limit.
    await request(app.http).get(`/v1/exercises/${unknownExercise}/media`).set(auth).expect(404);
  });

  it('R-S3: limits the exercise media upload routes for each tenant, also from many IPs', async () => {
    const session = await registerTrainer(app.http, 'throttle-media-tenant');
    const auth = { Authorization: `Bearer ${session.accessToken}` };
    const unknownExercise = '00000000-0000-4000-8000-000000000002';
    const body = { contentType: 'image/jpeg', sizeBytes: 10, rightsConfirmed: true };
    // `trust proxy` is 1, so each request comes from a different client IP.
    const from = (n: number) => ({ ...auth, 'X-Forwarded-For': `198.51.100.${n}` });
    for (let i = 0; i < 3; i += 1) {
      await request(app.http)
        .post(`/v1/exercises/${unknownExercise}/media/uploads`)
        .set(from(i + 1))
        .send(body)
        .expect(404);
    }
    const limited = await request(app.http)
      .post(`/v1/exercises/${unknownExercise}/media/youtube`)
      .set(from(10))
      .send({ url: 'https://youtu.be/dQw4w9WgXcQ', rightsConfirmed: true })
      .expect(429);
    expect(limited.body.code).toBe('RATE_LIMITED');
    expect(limited.headers['retry-after']).toBeDefined();
  });
});
