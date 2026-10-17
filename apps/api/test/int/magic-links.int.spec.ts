import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { Clock } from '../../src/common/clock';
import { createTestApp, createTestDatabase, insertClient, registerTrainer } from './harness';
import type { TestApp, TestDatabase, TrainerSession } from './harness';

class FakeClock extends Clock {
  offsetMs = 0;
  override now(): Date {
    return new Date(Date.now() + this.offsetMs);
  }
}

describe('magic links (RN13 to RN20)', () => {
  let db: TestDatabase;
  let app: TestApp;
  let trainer: TrainerSession;
  let clientId: string;
  const clock = new FakeClock();

  const auth = (token: string) => ({ Authorization: `Bearer ${token}` });
  const tokenOf = (url: string): string => url.split('/l/')[1]!;

  beforeAll(async () => {
    db = await createTestDatabase();
    app = await createTestApp(db, {
      override: (builder) => builder.overrideProvider(Clock).useValue(clock),
    });
    trainer = await registerTrainer(app.http, 'links');
    clientId = (await insertClient(db, trainer.tenantId, trainer.userId)).id;
  });

  afterAll(async () => {
    await app.close();
    await db.drop();
  });

  it('needs a PIN before the link can be used', async () => {
    const created = await request(app.http)
      .post(`/v1/clients/${clientId}/link`)
      .set(auth(trainer.accessToken))
      .expect(201);
    expect(created.body.url).toMatch(/^http:\/\/localhost:4321\/l\/[A-Za-z0-9_-]{43}$/);
    const noPin = await request(app.http)
      .post('/v1/link/unlock')
      .send({ token: tokenOf(created.body.url), pin: '123456' })
      .expect(409);
    expect(noPin.body.code).toBe('PIN_NOT_SET');
    await request(app.http)
      .put(`/v1/clients/${clientId}/pin`)
      .set(auth(trainer.accessToken))
      .send({ pin: '12345' })
      .expect(400);
    await request(app.http)
      .put(`/v1/clients/${clientId}/pin`)
      .set(auth(trainer.accessToken))
      .send({ pin: '123456' })
      .expect(204);
  });

  it('unlock: unknown token, wrong PIN x5 locks for 15 minutes, then unlock works and consent is required', async () => {
    const created = await request(app.http)
      .post(`/v1/clients/${clientId}/link`)
      .set(auth(trainer.accessToken))
      .expect(201);
    const token = tokenOf(created.body.url);
    const unknown = await request(app.http)
      .post('/v1/link/unlock')
      .send({ token: 'x'.repeat(43), pin: '123456' })
      .expect(401);
    expect(unknown.body.code).toBe('LINK_INVALID');

    for (let i = 0; i < 4; i += 1) {
      const wrong = await request(app.http)
        .post('/v1/link/unlock')
        .send({ token, pin: '000000' })
        .expect(401);
      expect(wrong.body.code).toBe('PIN_INVALID');
      expect(wrong.body.remainingAttempts).toBe(4 - i);
    }
    const locked = await request(app.http)
      .post('/v1/link/unlock')
      .send({ token, pin: '000000' })
      .expect(429);
    expect(locked.body.code).toBe('PIN_LOCKED');
    expect(locked.body.retryAfterSeconds).toBeGreaterThan(14 * 60);
    expect(locked.headers['retry-after']).toBeDefined();
    const correctWhileLocked = await request(app.http)
      .post('/v1/link/unlock')
      .send({ token, pin: '123456' })
      .expect(429);
    expect(correctWhileLocked.body.code).toBe('PIN_LOCKED');
    const lockAudit = await db.owner.auditLog.findFirst({
      where: { tenantId: trainer.tenantId, action: 'link.pin_locked', targetId: clientId },
    });
    expect(lockAudit).not.toBeNull();

    clock.offsetMs = 15 * 60 * 1000 + 1000;
    const unlocked = await request(app.http)
      .post('/v1/link/unlock')
      .send({ token, pin: '123456' })
      .expect(200);
    expect(unlocked.body.consentRequired).toBe(true);
    expect(unlocked.body.linkType).toBe('CLIENT');
    expect(unlocked.body.scopes).toEqual([
      'consent:accept',
      'sheet:view',
      'session:log',
      'history:view',
      'assessments:view',
    ]);
    expect(unlocked.body.client).toEqual({ firstName: 'Cliente', modality: 'PRESENCIAL' });
    expect(unlocked.body.trainerName).toMatch(/^Trainer/);
    expect(unlocked.headers['cache-control']).toBe('no-store');
    expect(unlocked.headers['referrer-policy']).toBe('no-referrer');
    const client = await db.owner.client.findUniqueOrThrow({ where: { id: clientId } });
    expect(client.pinFailedAttempts).toBe(0);
    expect(client.pinLockedUntil).toBeNull();

    const session: string = unlocked.body.sessionToken;
    const blocked = await request(app.http)
      .get('/v1/link/manifest.webmanifest')
      .set(auth(session))
      .set('X-Link-Token', token)
      .expect(403);
    expect(blocked.body.code).toBe('CONSENT_REQUIRED');
    await request(app.http)
      .post('/v1/link/consent')
      .set(auth(session))
      .send({ accepted: true, termsVersion: '2026-10', healthDataConsent: true })
      .expect(204);
    const consent = await db.owner.consent.findFirst({ where: { clientId } });
    expect(consent?.termsVersion).toBe('2026-10');
    expect(consent?.ipHash).toHaveLength(64);

    const manifest = await request(app.http)
      .get('/v1/link/manifest.webmanifest')
      .set(auth(session))
      .set('X-Link-Token', token)
      .expect(200);
    expect(manifest.headers['content-type']).toMatch(/application\/manifest\+json/);
    expect(manifest.body.start_url).toBe(`/l/${token}`);
    expect(manifest.body.scope).toBe(`/l/${token}`);
    expect(manifest.body.display).toBe('standalone');
    await request(app.http).get('/v1/link/manifest.webmanifest').set(auth(session)).expect(403);
    await request(app.http)
      .get('/v1/link/manifest.webmanifest')
      .set(auth(session))
      .set('X-Link-Token', 'y'.repeat(43))
      .expect(403);
    await request(app.http)
      .get('/v1/link/manifest.webmanifest')
      .set('X-Link-Token', token)
      .expect(401);

    const again = await request(app.http)
      .post('/v1/link/unlock')
      .send({ token, pin: '123456' })
      .expect(200);
    expect(again.body.consentRequired).toBe(false);
  });

  it('revoke and regenerate end the sessions at once (RN17); a PIN reset ends them too', async () => {
    const created = await request(app.http)
      .post(`/v1/clients/${clientId}/link`)
      .set(auth(trainer.accessToken))
      .expect(201);
    const token = tokenOf(created.body.url);
    const unlocked = await request(app.http)
      .post('/v1/link/unlock')
      .send({ token, pin: '123456' })
      .expect(200);
    await request(app.http)
      .get('/v1/link/manifest.webmanifest')
      .set(auth(unlocked.body.sessionToken))
      .set('X-Link-Token', token)
      .expect(200);

    const regenerated = await request(app.http)
      .post(`/v1/clients/${clientId}/link`)
      .set(auth(trainer.accessToken))
      .expect(201);
    const oldSession = await request(app.http)
      .get('/v1/link/manifest.webmanifest')
      .set(auth(unlocked.body.sessionToken))
      .set('X-Link-Token', token)
      .expect(410);
    expect(oldSession.body.code).toBe('LINK_REVOKED');
    const oldToken = await request(app.http)
      .post('/v1/link/unlock')
      .send({ token, pin: '123456' })
      .expect(410);
    expect(oldToken.body.code).toBe('LINK_REVOKED');
    const validLinks = await db.owner.magicLink.count({
      where: { clientId, type: 'CLIENT', revokedAt: null },
    });
    expect(validLinks).toBe(1);

    const newToken = tokenOf(regenerated.body.url);
    const newSession = (
      await request(app.http)
        .post('/v1/link/unlock')
        .send({ token: newToken, pin: '123456' })
        .expect(200)
    ).body.sessionToken;
    await request(app.http)
      .put(`/v1/clients/${clientId}/pin`)
      .set(auth(trainer.accessToken))
      .send({ pin: '654321' })
      .expect(204);
    const afterPin = await request(app.http)
      .get('/v1/link/manifest.webmanifest')
      .set(auth(newSession))
      .set('X-Link-Token', newToken)
      .expect(401);
    expect(afterPin.body.code).toBe('LINK_REVOKED');
    await request(app.http)
      .post('/v1/link/unlock')
      .send({ token: newToken, pin: '123456' })
      .expect(401);
    const fresh = (
      await request(app.http)
        .post('/v1/link/unlock')
        .send({ token: newToken, pin: '654321' })
        .expect(200)
    ).body.sessionToken;

    await request(app.http)
      .delete(`/v1/links/${regenerated.body.link.id}`)
      .set(auth(trainer.accessToken))
      .expect(204);
    await request(app.http)
      .get('/v1/link/manifest.webmanifest')
      .set(auth(fresh))
      .set('X-Link-Token', newToken)
      .expect(410);
    await request(app.http)
      .delete(`/v1/links/${regenerated.body.link.id}`)
      .set(auth(trainer.accessToken))
      .expect(204);
    const audit = await db.owner.auditLog.findMany({
      where: { tenantId: trainer.tenantId },
      select: { action: true },
    });
    expect(audit.map((row) => row.action)).toEqual(
      expect.arrayContaining([
        'link.create',
        'link.revoke',
        'client.pin.reset',
        'link.unlock',
        'consent.accept',
      ]),
    );
  });

  it('another tenant cannot reach the client, and a trainer cannot manage the clients of a colleague', async () => {
    const other = await registerTrainer(app.http, 'other');
    const crossTenant = await request(app.http)
      .post(`/v1/clients/${clientId}/link`)
      .set(auth(other.accessToken))
      .expect(404);
    expect(crossTenant.body.code).toBe('NOT_FOUND');
    await request(app.http)
      .put(`/v1/clients/${clientId}/pin`)
      .set(auth(other.accessToken))
      .send({ pin: '111111' })
      .expect(404);

    // A TRAINER-only colleague in the same tenant: own clients only (:own).
    const colleague = await db.owner.user.create({
      data: { email: `colleague-${Date.now()}@test.local`, name: 'Colleague', passwordHash: 'x' },
    });
    const trainerRole = await db.owner.role.findFirstOrThrow({
      where: { tenantId: null, key: 'TRAINER' },
    });
    await db.owner.membership.create({
      data: { userId: colleague.id, tenantId: trainer.tenantId, roleId: trainerRole.id },
    });
    const { TokenService } = await import('../../src/auth/token.service.js');
    const tokens = app.app.get(TokenService);
    const colleagueToken = (
      await tokens.signAccessToken({
        sub: colleague.id,
        tenantId: trainer.tenantId,
        roleIds: [trainerRole.id],
      })
    ).token;
    const notOwn = await request(app.http)
      .post(`/v1/clients/${clientId}/link`)
      .set(auth(colleagueToken))
      .expect(403);
    expect(notOwn.body.code).toBe('FORBIDDEN');
    const ownClient = await insertClient(db, trainer.tenantId, colleague.id, {
      name: 'Own Client',
    });
    await request(app.http)
      .post(`/v1/clients/${ownClient.id}/link`)
      .set(auth(colleagueToken))
      .expect(201);
    // The owner of the tenant manages every client (:tenant).
    await request(app.http)
      .post(`/v1/clients/${ownClient.id}/link`)
      .set(auth(trainer.accessToken))
      .expect(201);
  });

  it('an inactive client cannot unlock; an anamnesis link carries its own scopes', async () => {
    const inactive = await insertClient(db, trainer.tenantId, trainer.userId, {
      name: 'Inativo',
      status: 'INACTIVE',
    });
    await request(app.http)
      .put(`/v1/clients/${inactive.id}/pin`)
      .set(auth(trainer.accessToken))
      .send({ pin: '123456' })
      .expect(204);
    const created = await request(app.http)
      .post(`/v1/clients/${inactive.id}/link`)
      .set(auth(trainer.accessToken))
      .expect(201);
    const gone = await request(app.http)
      .post('/v1/link/unlock')
      .send({ token: tokenOf(created.body.url), pin: '123456' })
      .expect(410);
    expect(gone.body.code).toBe('LINK_REVOKED');

    const { MagicLinksService } = await import('../../src/magic-links/magic-links.service.js');
    const { PrismaService } = await import('../../src/tenancy/prisma.service.js');
    const links = app.app.get(MagicLinksService);
    const prisma = app.app.get(PrismaService);
    const anamnesisId = '00000000-0000-4000-8000-00000000aaaa';
    const expiresAt = new Date(clock.now().getTime() + 7 * 24 * 3600 * 1000);
    const result = await prisma.forTenant(trainer.tenantId).$transaction((tx) =>
      links.createAnamnesisLink(tx, {
        tenantId: trainer.tenantId,
        clientId,
        anamnesisId,
        expiresAt,
        createdById: trainer.userId,
      }),
    );
    expect(result.link.type).toBe('ANAMNESIS');
    expect(result.link.anamnesisId).toBe(anamnesisId);
    const unlocked = await request(app.http)
      .post('/v1/link/unlock')
      .send({ token: tokenOf(result.url), pin: '654321' })
      .expect(200);
    expect(unlocked.body.linkType).toBe('ANAMNESIS');
    expect(unlocked.body.scopes).toEqual(['consent:accept', 'anamnesis:view', 'anamnesis:submit']);
    // An anamnesis session has no `sheet:view` scope.
    await request(app.http)
      .post('/v1/link/consent')
      .set(auth(unlocked.body.sessionToken))
      .send({ accepted: true, termsVersion: '2026-10', healthDataConsent: true })
      .expect(204);
    const noScope = await request(app.http)
      .get('/v1/link/manifest.webmanifest')
      .set(auth(unlocked.body.sessionToken))
      .set('X-Link-Token', tokenOf(result.url))
      .expect(403);
    expect(noScope.body.code).toBe('FORBIDDEN');
    // Expired link.
    clock.offsetMs += 8 * 24 * 3600 * 1000;
    const expired = await request(app.http)
      .post('/v1/link/unlock')
      .send({ token: tokenOf(result.url), pin: '654321' })
      .expect(410);
    expect(expired.body.code).toBe('LINK_EXPIRED');
    clock.offsetMs = 0;
  });
});
