import { randomUUID } from 'node:crypto';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { Clock } from '../../src/common/clock';
import { RECONNECT_GRACE_MS } from '../../src/whatsapp/sender-state';
import { EVOLUTION_KEY, EvolutionStub } from './evolution-stub';
import type { StubInstance } from './evolution-stub';
import { createTestApp, createTestDatabase, insertClient, registerTrainer } from './harness';
import type { TestApp, TestDatabase, TrainerSession } from './harness';

const SECRET = 'webhook-secret-0123456789-0123456789';
const PHONE = '5511987654321';
const WEBHOOK = '/v1/webhooks/evolution';
const CONNECT = '/v1/whatsapp/instance/connect';
const CONNECTION = '/v1/whatsapp/instance/connection';

class TestClock extends Clock {
  offsetMs = 0;
  override now(): Date {
    return new Date(Date.now() + this.offsetMs);
  }
}

describe('WhatsApp on the Evolution API', () => {
  const stub = new EvolutionStub();
  const clock = new TestClock();
  let db: TestDatabase;
  let app: TestApp;
  let trainer: TrainerSession;

  beforeAll(async () => {
    db = await createTestDatabase();
    app = await createTestApp(db, {
      env: {
        EVOLUTION_API_URL: await stub.start(),
        EVOLUTION_API_KEY: EVOLUTION_KEY,
        EVOLUTION_WEBHOOK_SECRET: SECRET,
      },
      override: (builder) => builder.overrideProvider(Clock).useValue(clock),
    });
  });

  afterAll(async () => {
    for (const name of ['URL', 'KEY']) delete process.env[`EVOLUTION_API_${name}`];
    delete process.env['EVOLUTION_WEBHOOK_SECRET'];
    await app.close();
    await stub.stop();
    await db.drop();
  });

  beforeEach(async () => {
    clock.offsetMs = 0;
    trainer = await registerTrainer(app.http, 'whatsapp');
    await setPlan(trainer, 'PRO');
  });

  const setPlan = (session: TrainerSession, plan: 'FREE' | 'PRO') =>
    db.owner.tenant.update({ where: { id: session.tenantId }, data: { plan } });
  const as = (session: TrainerSession, method: 'get' | 'post', path: string) =>
    request(app.http)[method](path).set('Authorization', `Bearer ${session.accessToken}`);
  const connect = (body: object = { method: 'qrcode' }) => as(trainer, 'post', CONNECT).send(body);
  const senderRow = () =>
    db.owner.whatsappSender.findUniqueOrThrow({ where: { tenantId: trainer.tenantId } });
  const webhook = (instance: string, data: object, secret: string | null = SECRET) => {
    const call = request(app.http).post(WEBHOOK);
    if (secret) void call.set('X-Webhook-Secret', secret);
    return call.send({ event: 'connection.update', instance, data, apikey: 'secret-token' });
  };

  async function pair(): Promise<{ name: string; instance: StubInstance }> {
    const { body } = await connect().expect(200);
    const name = (body as { instanceId: string }).instanceId;
    const instance = stub.instances.get(name)!;
    instance.state = 'open';
    instance.ownerJid = `${PHONE}:3@s.whatsapp.net`;
    await webhook(name, { state: 'open' }).expect(200);
    expect((await senderRow()).status).toBe('connected');
    return { name, instance };
  }

  async function addClient(phone: string | null, data: object = {}): Promise<string> {
    const { id } = await insertClient(db, trainer.tenantId, trainer.userId, { name: 'Ana Lima' });
    await db.owner.client.update({ where: { id }, data: { phone, ...data } });
    return id;
  }
  const send = (clientId: string, body: object = { kind: 'WORKOUT_REMINDER' }) =>
    as(trainer, 'post', `/v1/clients/${clientId}/whatsapp/messages`).send(body);

  describe('pairing', () => {
    it('makes an opaque instance, encrypts its token, and gives the QR code', async () => {
      const { body } = await connect().expect(200);
      expect(body).toMatchObject({ status: 'connecting', qrCode: '2@qr', pairingCode: null });
      const row = await senderRow();
      expect(row.instanceName).toBe(body.instanceId);
      const { token } = stub.instances.get(row.instanceName)!;
      expect(Buffer.from(row.tokenCiphertext).includes(token)).toBe(false);
      const created = JSON.stringify(stub.created.at(-1));
      expect(created).not.toContain(trainer.tenantId);
      expect(stub.created.at(-1)).toMatchObject({
        webhook: { headers: { 'X-Webhook-Secret': SECRET }, events: ['CONNECTION_UPDATE'] },
      });
    });

    it('a change to the pairing code replaces the instance that waits', async () => {
      const first = await connect().expect(200);
      const second = await connect({ method: 'pairing_code', phone: PHONE }).expect(200);
      expect(second.body.pairingCode).toBe('ABCD1234');
      expect(second.body.instanceId).not.toBe(first.body.instanceId);
      expect(stub.instances.has(first.body.instanceId as string)).toBe(false);
      // A late webhook of the old instance has no effect.
      await webhook(first.body.instanceId as string, { state: 'open' }).expect(200);
      expect((await senderRow()).status).toBe('connecting');
    });

    it('the connection route gives the codes, then the connected number without a webhook', async () => {
      await as(trainer, 'get', CONNECTION).expect(409);
      const { body } = await connect().expect(200);
      const waiting = await as(trainer, 'get', CONNECTION).expect(200);
      expect(waiting.body).toMatchObject({ status: 'connecting', qrCode: '2@qr' });
      const instance = stub.instances.get(body.instanceId as string)!;
      instance.state = 'open';
      instance.ownerJid = `${PHONE}:3@s.whatsapp.net`;
      const open = await as(trainer, 'get', CONNECTION).expect(200);
      expect(open.body).toMatchObject({ status: 'connected', qrCode: null });
      const status = await as(trainer, 'get', '/v1/whatsapp/status').expect(200);
      expect(status.body).toMatchObject({
        configured: true,
        instanceStatus: 'connected',
        phoneMasked: '5511*******21',
      });
    });

    it('keeps a connected number, and a number that connects again in the grace time', async () => {
      const { name, instance } = await pair();
      expect((await connect().expect(200)).body).toMatchObject({
        instanceId: name,
        status: 'connected',
      });
      instance.state = 'connecting';
      expect((await connect().expect(200)).body).toMatchObject({
        instanceId: name,
        status: 'connecting',
        qrCode: null,
      });
      clock.offsetMs = RECONNECT_GRACE_MS + 1_000;
      expect((await connect().expect(200)).body.instanceId).not.toBe(name);
    });

    it('two parallel requests leave one instance for the tenant', async () => {
      const before = stub.instances.size;
      const replies = await Promise.all([connect(), connect()]);
      // The second request gets 409, or 200 when it starts after the end of the first one.
      const statuses = replies.map((reply) => reply.status);
      expect(statuses).toContain(200);
      expect(statuses.filter((status) => status !== 200 && status !== 409)).toEqual([]);
      expect(stub.instances.size).toBe(before + 1);
      expect(stub.instances.has((await senderRow()).instanceName)).toBe(true);
    });

    it('a request that replaces an instance before its creation leaves no orphan', async () => {
      const before = stub.instances.size;
      stub.beforeCreate = async () => {
        stub.beforeCreate = null;
        await connect().expect(200);
      };
      await connect().expect(409);
      expect(stub.instances.size).toBe(before + 1);
      expect(stub.instances.has((await senderRow()).instanceName)).toBe(true);
    });

    it('refuses a plan without WhatsApp, and a pairing code without a phone', async () => {
      await connect({ method: 'pairing_code' }).expect(400);
      await setPlan(trainer, 'FREE');
      expect((await connect().expect(403)).body.code).toBe('WHATSAPP_FEATURE_DISABLED');
    });
  });

  describe('webhook', () => {
    it('refuses a request without the secret or with a wrong secret', async () => {
      const { name } = await pair();
      const close = { state: 'close', statusReason: 401 };
      await webhook(name, close, null).expect(401);
      await webhook(name, close, 'x'.repeat(SECRET.length)).expect(401);
      expect((await senderRow()).status).toBe('connected');
    });

    it('a final close needs a new pairing, and a repeated event changes nothing', async () => {
      const { name } = await pair();
      await webhook(name, { state: 'close', statusReason: 403 }).expect(200);
      const row = await senderRow();
      expect(row).toMatchObject({ status: 'banned', lastStatusReason: 403, connectedAt: null });
      await webhook(name, { state: 'close', statusReason: 403 }).expect(200);
      expect((await senderRow()).updatedAt).toEqual(row.updatedAt);
    });

    it('a late `open` after the final close does not connect the number again', async () => {
      const { name, instance } = await pair();
      instance.state = 'close';
      await webhook(name, { state: 'close', statusReason: 401 }).expect(200);
      await webhook(name, { state: 'open' }).expect(200);
      await webhook(name, { state: 'connecting' }).expect(200);
      expect(await senderRow()).toMatchObject({ status: 'disconnected', connectedAt: null });
      // The trainer can pair again at once.
      expect((await connect().expect(200)).body).toMatchObject({ qrCode: '2@qr' });
    });

    it('a final close during a live read stays: the stale read stores nothing', async () => {
      const { name, instance } = await pair();
      instance.state = 'close';
      // The close arrives after the read of the row and before the write of the live state.
      stub.beforeState = async () => {
        stub.beforeState = null;
        await webhook(name, { state: 'close', statusReason: 401 }).expect(200);
      };
      await as(trainer, 'get', CONNECTION).expect(200);
      expect(await senderRow()).toMatchObject({ status: 'disconnected', connectedAt: null });
    });

    it('accepts an unknown instance and an unknown event without an effect', async () => {
      await webhook(randomUUID(), { state: 'open' }).expect(200, { received: true });
      await webhook('not-a-uuid', { state: 'open' }).expect(200, { received: true });
      await request(app.http)
        .post(WEBHOOK)
        .set('X-Webhook-Secret', SECRET)
        .send({ event: 'messages.upsert', data: {} })
        .expect(200, { received: true });
    });
  });

  describe('send', () => {
    it('sends to the client and writes an audit row without the text', async () => {
      const { name } = await pair();
      const clientId = await addClient('(11) 91234-5678');
      const { body } = await send(clientId).expect(201);
      expect(body).toMatchObject({ status: 'queued', to: '5511912345678', clientId });
      expect(stub.sent.at(-1)).toEqual({
        instance: name,
        number: '5511912345678',
        text: body.text,
      });
      const audit = await db.owner.auditLog.findFirstOrThrow({
        where: { tenantId: trainer.tenantId, action: 'whatsapp.message.send' },
      });
      expect(audit).toMatchObject({ targetId: clientId, reason: 'WORKOUT_REMINDER' });
    });

    it('a repeated Idempotency-Key sends one message', async () => {
      await pair();
      const clientId = await addClient('11912345678');
      const before = stub.sent.length;
      const key = randomUUID();
      await send(clientId).set('Idempotency-Key', key).expect(201);
      await send(clientId).set('Idempotency-Key', key).expect(201);
      expect(stub.sent.length).toBe(before + 1);
    });

    it('reads the live state: a stale `connected` in the database gives 409, not a send', async () => {
      const { instance } = await pair();
      const clientId = await addClient('11912345678');
      instance.state = 'connecting';
      const before = stub.sent.length;
      const { body } = await send(clientId).expect(409);
      expect(body.code).toBe('WHATSAPP_INSTANCE_NOT_READY');
      expect(stub.sent.length).toBe(before);
    });

    it.each([
      [{ status: 'INACTIVE' }, 'CLIENT_INACTIVE'],
      [{ paymentStatus: 'OVERDUE' }, 'CLIENT_OVERDUE'],
    ])('blocks a client with %o', async (data, reason) => {
      await pair();
      const clientId = await addClient('11912345678', data);
      const { body } = await send(clientId).expect(422);
      expect(body).toMatchObject({ code: 'WHATSAPP_RECIPIENT_BLOCKED', reason });
    });

    it('blocks a phone in the request that belongs to no client', async () => {
      await pair();
      const clientId = await addClient('11912345678');
      const { body } = await send(clientId, { kind: 'WORKOUT_REMINDER', phone: '5521900001111' });
      expect(body).toMatchObject({
        code: 'WHATSAPP_RECIPIENT_BLOCKED',
        reason: 'NOT_IN_PORTFOLIO',
      });
    });

    it('refuses a client without a phone, and a client of a different tenant', async () => {
      await pair();
      const noPhone = await send(await addClient(null)).expect(422);
      expect(noPhone.body.code).toBe('WHATSAPP_CLIENT_PHONE_INVALID');
      const foreign = await addClient('11912345678');
      trainer = await registerTrainer(app.http, 'whatsapp-b');
      await setPlan(trainer, 'PRO');
      await send(foreign).expect(404);
    });
  });

  it('admin: the override gives and removes WhatsApp, with an audit row', async () => {
    await setPlan(trainer, 'FREE');
    const { TokenService } = await import('../../src/auth/token.service.js');
    const admin = await db.owner.user.findFirstOrThrow({ where: { email: 'admin@test.local' } });
    const role = await db.owner.role.findFirstOrThrow({
      where: { tenantId: null, key: 'PLATFORM_ADMIN' },
    });
    const { token } = await app.app
      .get(TokenService)
      .signAccessToken({ sub: admin.id, tenantId: null, roleIds: [role.id] });
    const path = `/v1/admin/tenants/${trainer.tenantId}/whatsapp`;
    const put = (enabled: boolean | null) =>
      request(app.http)
        .put(path)
        .set('Authorization', `Bearer ${token}`)
        .send({ enabled, reason: 'contrato novo' });

    expect((await put(true).expect(200)).body).toMatchObject({ enabled: true, override: true });
    await connect().expect(200);
    const read = await request(app.http)
      .get(path)
      .set('Authorization', `Bearer ${token}`)
      .expect(200);
    expect(read.body).toMatchObject({ instanceStatus: 'connecting', planIncluded: false });
    expect((await put(null).expect(200)).body).toMatchObject({ enabled: false, override: null });
    await connect().expect(403);
    const rows = await db.owner.auditLog.count({
      where: { tenantId: trainer.tenantId, action: 'admin.tenant.whatsapp' },
    });
    expect(rows).toBe(2);
  });
});
