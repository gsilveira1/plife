import { randomUUID } from 'node:crypto';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createTestApp, createTestDatabase, registerTrainer } from './harness';
import type { TestApp, TestDatabase, TrainerSession } from './harness';

/** Idempotency store (S3/A7): small replay body, 24 h expiry, no storage for secrets, and the purge. */
describe('idempotency store (S3/A7)', () => {
  let db: TestDatabase;
  let app: TestApp;
  let trainer: TrainerSession;
  let other: TrainerSession;

  const auth = (token: string) => ({ Authorization: `Bearer ${token}` });
  const DAY_MS = 24 * 3600 * 1000;

  beforeAll(async () => {
    db = await createTestDatabase();
    app = await createTestApp(db);
    trainer = await registerTrainer(app.http, 'idem');
    other = await registerTrainer(app.http, 'idem-other');
    await db.owner.tenant.update({ where: { id: trainer.tenantId }, data: { plan: 'STUDIO' } });
  });

  afterAll(async () => {
    await app.close();
    await db.drop();
  });

  it('stores only the id fields with a 24 h expiry and keeps the replay contract', async () => {
    const key = randomUUID();
    const body = {
      name: 'Pessoa Idempotente',
      phone: '+55 51 97777-6666',
      goal: 'objetivo privado',
      modality: 'PRESENCIAL',
    };
    const before = Date.now();
    const first = await request(app.http)
      .post('/v1/clients')
      .set(auth(trainer.accessToken))
      .set('Idempotency-Key', key)
      .send(body)
      .expect(201);
    expect(first.headers['idempotency-replayed']).toBe('false');
    expect(first.body.name).toBe(body.name);

    const stored = await db.owner.idempotencyKey.findUniqueOrThrow({
      where: { scope_key: { scope: `user:${trainer.userId}`, key } },
    });
    expect(stored.statusCode).toBe(201);
    expect(stored.response).toEqual({
      id: first.body.id,
      tenantId: trainer.tenantId,
      trainerId: trainer.userId,
    });
    const raw = JSON.stringify(stored.response);
    expect(raw).not.toContain(body.name);
    expect(raw).not.toContain(body.phone);
    expect(raw).not.toContain(body.goal);
    const ttl = stored.expiresAt.getTime() - before;
    expect(ttl).toBeGreaterThanOrEqual(DAY_MS - 1000);
    expect(ttl).toBeLessThanOrEqual(DAY_MS + 60_000);

    const replay = await request(app.http)
      .post('/v1/clients')
      .set(auth(trainer.accessToken))
      .set('Idempotency-Key', key)
      .send(body)
      .expect(201);
    expect(replay.headers['idempotency-replayed']).toBe('true');
    expect(replay.body).toEqual({
      id: first.body.id,
      tenantId: trainer.tenantId,
      trainerId: trainer.userId,
    });

    const reused = await request(app.http)
      .post('/v1/clients')
      .set(auth(trainer.accessToken))
      .set('Idempotency-Key', key)
      .send({ ...body, name: 'Outra Pessoa' })
      .expect(422);
    expect(reused.body.code).toBe('IDEMPOTENCY_KEY_REUSED');
    expect(await db.owner.client.count({ where: { name: body.name } })).toBe(1);
  });

  it('an expired key is not replayed: the request runs again and stores a new row', async () => {
    const key = randomUUID();
    const body = { name: 'Pessoa Expirada', modality: 'PRESENCIAL' };
    const first = await request(app.http)
      .post('/v1/clients')
      .set(auth(trainer.accessToken))
      .set('Idempotency-Key', key)
      .send(body)
      .expect(201);
    const where = { scope_key: { scope: `user:${trainer.userId}`, key } };
    await db.owner.idempotencyKey.update({
      where,
      data: { expiresAt: new Date(Date.now() - 1000) },
    });
    const again = await request(app.http)
      .post('/v1/clients')
      .set(auth(trainer.accessToken))
      .set('Idempotency-Key', key)
      .send(body)
      .expect(201);
    expect(again.headers['idempotency-replayed']).toBe('false');
    expect(again.body.id).not.toBe(first.body.id);
    const stored = await db.owner.idempotencyKey.findUniqueOrThrow({ where });
    expect(stored.response).toEqual({
      id: again.body.id,
      tenantId: trainer.tenantId,
      trainerId: trainer.userId,
    });
    expect(stored.expiresAt.getTime()).toBeGreaterThan(Date.now());
  });

  it('never stores the response of a route that returns a secret (magic link and anamnesis link)', async () => {
    const client = await request(app.http)
      .post('/v1/clients')
      .set(auth(trainer.accessToken))
      .send({ name: 'Pessoa Link', modality: 'PRESENCIAL' })
      .expect(201);
    const linkKey = randomUUID();
    const first = await request(app.http)
      .post(`/v1/clients/${client.body.id}/link`)
      .set(auth(trainer.accessToken))
      .set('Idempotency-Key', linkKey)
      .expect(201);
    expect(first.body.url).toContain('/l/');
    const second = await request(app.http)
      .post(`/v1/clients/${client.body.id}/link`)
      .set(auth(trainer.accessToken))
      .set('Idempotency-Key', linkKey)
      .expect(201);
    expect(second.headers['idempotency-replayed']).toBeUndefined();
    expect(second.body.url).not.toBe(first.body.url);

    const anamnesisKey = randomUUID();
    await request(app.http)
      .post(`/v1/clients/${client.body.id}/anamneses`)
      .set(auth(trainer.accessToken))
      .set('Idempotency-Key', anamnesisKey)
      .send({})
      .expect(201);
    expect(
      await db.owner.idempotencyKey.count({ where: { key: { in: [linkKey, anamnesisKey] } } }),
    ).toBe(0);
  });

  it('purgeExpired deletes only the expired rows of the given tenant, or only the platform rows', async () => {
    const now = new Date();
    const past = new Date(now.getTime() - 1000);
    const future = new Date(now.getTime() + DAY_MS);
    const row = (scope: string, tenantId: string | null, expiresAt: Date) => ({
      scope,
      key: randomUUID(),
      tenantId,
      requestHash: 'h',
      statusCode: 201,
      response: { id: randomUUID() },
      expiresAt,
    });
    await db.owner.idempotencyKey.createMany({
      data: [
        row('purge:a', trainer.tenantId, past),
        row('purge:a', trainer.tenantId, past),
        row('purge:a', trainer.tenantId, future),
        row('purge:b', other.tenantId, past),
        row('purge:p', null, past),
        row('purge:p', null, future),
      ],
    });
    const { IdempotencyPurgeService } =
      await import('../../src/common/idempotency/idempotency-purge.service.js');
    const purge = app.app.get(IdempotencyPurgeService);
    const count = (tenantId: string | null) =>
      db.owner.idempotencyKey.count({ where: { scope: { startsWith: 'purge:' }, tenantId } });

    await expect(purge.purgeExpired(trainer.tenantId, now)).resolves.toBe(2);
    expect(await count(trainer.tenantId)).toBe(1);
    expect(await count(other.tenantId)).toBe(1);
    expect(await count(null)).toBe(2);

    await expect(purge.purgeExpired(null, now)).resolves.toBe(1);
    expect(await count(null)).toBe(1);
    expect(await count(other.tenantId)).toBe(1);
    await expect(purge.purgeExpired(null, now)).resolves.toBe(0);
  });
});
