import request from 'supertest';
import { afterAll, beforeAll, describe, expect, inject, it } from 'vitest';
import { Clock } from '../../src/common/clock';
import {
  OffsetClock,
  createTestApp,
  createTestDatabase,
  insertClient,
  registerTrainer,
} from './harness';
import type { TestApp, TestDatabase, TrainerSession } from './harness';
import { loginPlatform } from './platform-session';
import type { PlatformSession } from './platform-session';

const NOT_A_UUID = 'not-a-uuid';
const INSTANT = '2026-10-18T10:00:00.000Z';
const b64 = (text: string) => Buffer.from(text, 'utf8').toString('base64url');
const auth = (token: string) => ({ Authorization: `Bearer ${token}` });

/**
 * Finding A10, shared keyset cursor codec: a cursor with the shape of a list and an id that is not a UUID
 * is a 400 `VALIDATION_FAILED` on every list. Before the fix, the id went to a `uuid` column (500), or an
 * admin list ignored the cursor and answered the first page (a silent failure).
 */
describe('list cursors with an id that is not a UUID', () => {
  const clock = new OffsetClock();
  let db: TestDatabase;
  let app: TestApp;
  let trainer: TrainerSession;
  let admin: PlatformSession;
  let clientId: string;

  beforeAll(async () => {
    db = await createTestDatabase();
    app = await createTestApp(db, {
      override: (builder) => builder.overrideProvider(Clock).useValue(clock),
    });
    trainer = await registerTrainer(app.http, 'cursor-owner');
    clientId = (await insertClient(db, trainer.tenantId, trainer.userId)).id;
    const ctx = inject('pgTest');
    admin = await loginPlatform(app.http, clock, ctx.adminEmail, ctx.adminPassword);
  });

  afterAll(async () => {
    await app.close();
    await db.drop();
  });

  const nameIdCursor = b64(JSON.stringify({ n: 'Ana', i: NOT_A_UUID }));

  it.each([
    ['clients', () => '/v1/clients', nameIdCursor],
    ['exercises', () => '/v1/exercises', nameIdCursor],
    ['service plans', () => '/v1/service-plans', nameIdCursor],
    [
      'sheets of a client',
      () => `/v1/clients/${clientId}/sheets`,
      b64(JSON.stringify({ c: INSTANT, i: NOT_A_UUID })),
    ],
    ['sheets', () => '/v1/sheets', b64(JSON.stringify({ c: INSTANT, i: NOT_A_UUID }))],
    ['anamneses', () => `/v1/clients/${clientId}/anamneses`, b64(NOT_A_UUID)],
    ['sessions', () => `/v1/clients/${clientId}/sessions`, b64(`${INSTANT}|${NOT_A_UUID}`)],
    ['assessments', () => `/v1/clients/${clientId}/assessments`, b64(`${INSTANT}|${NOT_A_UUID}`)],
  ])('trainer list: %s', async (_name, path, cursor) => {
    const response = await request(app.http)
      .get(path())
      .query({ cursor })
      .set(auth(trainer.accessToken));
    expect(response.status).toBe(400);
    expect(response.body.code).toBe('VALIDATION_FAILED');
  });

  it.each([
    ['tenants', '/v1/admin/tenants'],
    ['users', '/v1/admin/users'],
    ['audit', '/v1/admin/audit'],
    ['exercise library', '/v1/admin/exercise-library'],
  ])('admin list: %s', async (_name, path) => {
    const response = await request(app.http)
      .get(path)
      .query({ cursor: b64(NOT_A_UUID) })
      .set(auth(admin.accessToken));
    expect(response.status).toBe(400);
    expect(response.body.code).toBe('VALIDATION_FAILED');
  });
});
