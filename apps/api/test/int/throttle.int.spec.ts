import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createTestApp, createTestDatabase, registerTrainer } from './harness';
import type { TestApp, TestDatabase } from './harness';

describe('rate limit of the sensitive public routes', () => {
  let db: TestDatabase;
  let app: TestApp;

  beforeAll(async () => {
    db = await createTestDatabase();
    app = await createTestApp(db, { env: { THROTTLE_AUTH_LIMIT: '3' } });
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
      await request(app.http).post('/v1/auth/mfa/setup').set(auth).expect(200);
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
});
