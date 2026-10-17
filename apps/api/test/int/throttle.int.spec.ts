import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createTestApp, createTestDatabase } from './harness';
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
});
