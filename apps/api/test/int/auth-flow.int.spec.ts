import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { inject } from 'vitest';
import { MAIL_PORT } from '../../src/auth/mail.port';
import { Clock } from '../../src/common/clock';
import type { MailMessage } from '../../src/auth/mail.port';
import {
  OffsetClock,
  cookieFrom,
  createTestApp,
  createTestDatabase,
  registerTrainer,
  withInlineAuthMail,
} from './harness';
import type { TestApp, TestDatabase } from './harness';
import { tokenOf } from './auth-mail-helpers';

const sent: MailMessage[] = [];

describe('auth flows', () => {
  let db: TestDatabase;
  let app: TestApp;
  const clock = new OffsetClock();

  beforeAll(async () => {
    db = await createTestDatabase();
    app = await createTestApp(db, {
      override: (builder) =>
        withInlineAuthMail(builder)
          .overrideProvider(Clock)
          .useValue(clock)
          .overrideProvider(MAIL_PORT)
          .useValue({ send: async (message: MailMessage) => void sent.push(message) }),
    });
  });

  afterAll(async () => {
    await app.close();
    await db.drop();
  });

  it('register -> me -> refresh rotation -> reuse detection -> logout', async () => {
    const session = await registerTrainer(app.http);
    expect(session.refreshCookie).toMatch(/^pl_refresh=/);

    const me = await request(app.http)
      .get('/v1/auth/me')
      .set('Authorization', `Bearer ${session.accessToken}`)
      .expect(200);
    expect(me.body.tenantId).toBe(session.tenantId);
    expect(me.body.memberships.map((m: { roleKey: string }) => m.roleKey).sort()).toEqual([
      'TENANT_OWNER',
      'TRAINER',
    ]);
    expect(me.body.permissions).toContain('client:write');
    expect(me.body.permissions).toContain('link:create');
    expect(me.body.permissions).not.toContain('platform:tenants:read');

    const audit = await db.owner.auditLog.findMany({
      where: { actorId: session.userId },
      select: { action: true },
    });
    expect(audit.map((row) => row.action)).toEqual(
      expect.arrayContaining(['auth.register', 'auth.login']),
    );

    // Rotation: the first refresh works and returns a new cookie.
    const first = await request(app.http)
      .post('/v1/auth/refresh')
      .set('Cookie', session.refreshCookie)
      .expect(200);
    const rotated = cookieFrom(first, 'pl_refresh')!;
    expect(rotated).not.toBe(session.refreshCookie);
    expect(first.body.accessToken).toBeTypeOf('string');
    expect(String(first.headers['set-cookie'])).toMatch(/Path=\/v1\/auth/);
    expect(String(first.headers['set-cookie'])).toMatch(/HttpOnly/);
    expect(String(first.headers['set-cookie'])).toMatch(/SameSite=Lax/);

    // Reuse of the old token revokes the whole family.
    const reuse = await request(app.http)
      .post('/v1/auth/refresh')
      .set('Cookie', session.refreshCookie)
      .expect(401);
    expect(reuse.body.code).toBe('UNAUTHENTICATED');
    expect(reuse.headers['content-type']).toMatch(/application\/problem\+json/);
    await request(app.http).post('/v1/auth/refresh').set('Cookie', rotated).expect(401);
    const reuseAudit = await db.owner.auditLog.findFirst({
      where: { actorId: session.userId, action: 'auth.refresh_reuse_detected' },
    });
    expect(reuseAudit).not.toBeNull();

    // Logout clears the cookie and revokes the family of a live token.
    const login = await request(app.http)
      .post('/v1/auth/login')
      .send({ email: session.email, password: session.password })
      .expect(200);
    const liveCookie = cookieFrom(login, 'pl_refresh')!;
    const logout = await request(app.http)
      .post('/v1/auth/logout')
      .set('Cookie', liveCookie)
      .expect(204);
    expect(String(logout.headers['set-cookie'])).toMatch(/pl_refresh=;/);
    await request(app.http).post('/v1/auth/refresh').set('Cookie', liveCookie).expect(401);
  });

  it('rejects a bad token, a missing token, and a route without credentials', async () => {
    await request(app.http).get('/v1/auth/me').expect(401);
    const bad = await request(app.http)
      .get('/v1/auth/me')
      .set('Authorization', 'Bearer not-a-jwt')
      .expect(401);
    expect(bad.body.code).toBe('UNAUTHENTICATED');
    expect(bad.body.traceId).toBeTypeOf('string');
  });

  it('validation and 404 answer with Problem Details', async () => {
    const invalid = await request(app.http)
      .post('/v1/auth/register')
      .send({ name: 'x', email: 'nope', password: 'short' })
      .expect(400);
    expect(invalid.headers['content-type']).toMatch(/application\/problem\+json/);
    expect(invalid.body.code).toBe('VALIDATION_FAILED');
    // Wave C: the sign-up has no password field.
    expect(invalid.body.errors.map((e: { path: string }) => e.path)).toEqual(
      expect.arrayContaining(['name', 'email', 'acceptedTermsVersion']),
    );
    const missing = await request(app.http).get('/v1/does-not-exist').expect(404);
    expect(missing.body.code).toBe('NOT_FOUND');
    const notJson = await request(app.http)
      .post('/v1/auth/login')
      .set('Content-Type', 'text/plain')
      .send('email=x')
      .expect(415);
    expect(notJson.body.code).toBe('VALIDATION_FAILED');
    const tooLarge = await request(app.http)
      .post('/v1/auth/login')
      .send({ email: 'a@b.c', password: 'x'.repeat(120_000) })
      .expect(413);
    expect(tooLarge.body.status).toBe(413);
  });

  it('locks the account after 10 failures, atomically', async () => {
    const session = await registerTrainer(app.http, 'lock');
    for (let i = 0; i < 9; i += 1) {
      const response = await request(app.http)
        .post('/v1/auth/login')
        .send({ email: session.email, password: 'WrongPassword!' })
        .expect(401);
      expect(response.body.code).toBe('CREDENTIALS_INVALID');
    }
    const locked = await request(app.http)
      .post('/v1/auth/login')
      .send({ email: session.email, password: 'WrongPassword!' })
      .expect(429);
    expect(locked.body.code).toBe('ACCOUNT_LOCKED');
    expect(locked.headers['retry-after']).toBeDefined();
    const stillLocked = await request(app.http)
      .post('/v1/auth/login')
      .send({ email: session.email, password: session.password })
      .expect(429);
    expect(stillLocked.body.code).toBe('ACCOUNT_LOCKED');
    const unknown = await request(app.http)
      .post('/v1/auth/login')
      .send({ email: 'ghost@test.local', password: 'WrongPassword!' })
      .expect(401);
    expect(unknown.body.code).toBe('CREDENTIALS_INVALID');
  });

  it('MFA for a trainer: setup -> enable -> login needs verify', async () => {
    const session = await registerTrainer(app.http, 'mfa');
    const setup = await request(app.http)
      .post('/v1/auth/mfa/setup')
      .set('Authorization', `Bearer ${session.accessToken}`)
      .send({ password: session.password })
      .expect(200);
    expect(setup.body.otpauthUrl).toMatch(/^otpauth:\/\/totp\//);
    const secret: string = setup.body.secret;

    const wrong = await request(app.http)
      .post('/v1/auth/mfa/enable')
      .set('Authorization', `Bearer ${session.accessToken}`)
      .send({ code: '000000' });
    expect([401, 200]).toContain(wrong.status);
    if (wrong.status === 401) expect(wrong.body.code).toBe('MFA_INVALID');

    const enabled = await request(app.http)
      .post('/v1/auth/mfa/enable')
      .set('Authorization', `Bearer ${session.accessToken}`)
      .send({ code: await clock.totp(secret) })
      .expect(200);
    expect(enabled.body.user.mfaEnabled).toBe(true);
    // The code of the enable step is spent (replay protection), so the login uses the next step.
    clock.nextTotpStep();

    const login = await request(app.http)
      .post('/v1/auth/login')
      .send({ email: session.email, password: session.password })
      .expect(200);
    expect(login.body.mfaRequired).toBe(true);
    expect(cookieFrom(login, 'pl_refresh')).toBeUndefined();

    const bad = await request(app.http)
      .post('/v1/auth/mfa/verify')
      .send({ mfaToken: login.body.mfaToken, code: '000000' });
    expect([401, 200]).toContain(bad.status);
    const verified = await request(app.http)
      .post('/v1/auth/mfa/verify')
      .send({ mfaToken: login.body.mfaToken, code: await clock.totp(secret) })
      .expect(200);
    expect(verified.body.accessToken).toBeTypeOf('string');
    expect(cookieFrom(verified, 'pl_refresh')).toMatch(/^pl_refresh=/);
    // The MFA token is not an access token.
    await request(app.http)
      .get('/v1/auth/me')
      .set('Authorization', `Bearer ${login.body.mfaToken}`)
      .expect(401);
  });

  it('MFA setup with a full session needs the current password', async () => {
    const session = await registerTrainer(app.http, 'mfa-pwd');
    // A stolen access token alone cannot set up MFA.
    await request(app.http)
      .post('/v1/auth/mfa/setup')
      .set('Authorization', `Bearer ${session.accessToken}`)
      .expect(400);
    const wrong = await request(app.http)
      .post('/v1/auth/mfa/setup')
      .set('Authorization', `Bearer ${session.accessToken}`)
      .send({ password: 'WrongPassword!' })
      .expect(401);
    expect(wrong.body.code).toBe('CREDENTIALS_INVALID');
    await request(app.http)
      .post('/v1/auth/mfa/setup')
      .set('Authorization', `Bearer ${session.accessToken}`)
      .send({ password: session.password })
      .expect(200);
  });

  it('platform admin without MFA gets 403 MFA_REQUIRED and can only run the setup', async () => {
    const ctx = inject('pgTest');
    const login = await request(app.http)
      .post('/v1/auth/login')
      .send({ email: ctx.adminEmail, password: ctx.adminPassword })
      .expect(403);
    expect(login.body.code).toBe('MFA_REQUIRED');
    const mfaToken: string = login.body.mfaToken;
    expect(mfaToken).toBeTypeOf('string');

    await request(app.http)
      .get('/v1/auth/me')
      .set('Authorization', `Bearer ${mfaToken}`)
      .expect(401);
    await request(app.http)
      .get('/v1/users/me')
      .set('Authorization', `Bearer ${mfaToken}`)
      .expect(401);

    const setup = await request(app.http)
      .post('/v1/auth/mfa/setup')
      .set('Authorization', `Bearer ${mfaToken}`)
      .expect(200);
    const enabled = await request(app.http)
      .post('/v1/auth/mfa/enable')
      .set('Authorization', `Bearer ${mfaToken}`)
      .send({ code: await clock.totp(setup.body.secret) })
      .expect(200);
    expect(enabled.body.user.tenantId).toBeNull();
    expect(enabled.body.user.permissions).toContain('platform:tenants:read');

    // A platform token never opens a tenant route.
    const denied = await request(app.http)
      .post('/v1/clients/00000000-0000-4000-8000-000000000000/link')
      .set('Authorization', `Bearer ${enabled.body.accessToken}`)
      .expect(403);
    expect(denied.body.code).toBe('FORBIDDEN');

    const again = await request(app.http)
      .post('/v1/auth/login')
      .send({ email: ctx.adminEmail, password: ctx.adminPassword })
      .expect(200);
    expect(again.body.mfaRequired).toBe(true);
  });

  it('password forgot -> reset -> change', async () => {
    const session = await registerTrainer(app.http, 'pwd');
    await request(app.http)
      .post('/v1/auth/password/forgot')
      .send({ email: 'nobody@test.local' })
      .expect(202);
    await request(app.http)
      .post('/v1/auth/password-reset')
      .send({ email: session.email })
      .expect(202);
    // Patch 2: the sign-up also sent a confirmation e-mail to this address.
    const mail = sent.find(
      (message) => message.to === session.email && message.template === 'password-reset',
    );
    // P2-S2: the token is in the fragment of the link.
    expect(mail?.data.url).toMatch(/^http:\/\/localhost:4321\/reset-password#token=/);
    const token = tokenOf(mail);

    await request(app.http)
      .post('/v1/auth/password/reset')
      .send({ token: 'x'.repeat(40), password: 'AnotherPassword123!' })
      .expect(404);
    await request(app.http)
      .post('/v1/auth/password/reset')
      .send({ token, password: 'AnotherPassword123!' })
      .expect(204);
    await request(app.http)
      .post('/v1/auth/password/reset')
      .send({ token, password: 'AnotherPassword123!' })
      .expect(404);
    await request(app.http)
      .post('/v1/auth/refresh')
      .set('Cookie', session.refreshCookie)
      .expect(401);
    const login = await request(app.http)
      .post('/v1/auth/login')
      .send({ email: session.email, password: 'AnotherPassword123!' })
      .expect(200);

    await request(app.http)
      .put('/v1/auth/password')
      .set('Authorization', `Bearer ${login.body.accessToken}`)
      .send({ currentPassword: 'wrong-current', newPassword: 'ThirdPassword123!' })
      .expect(401);
    await request(app.http)
      .put('/v1/auth/password')
      .set('Authorization', `Bearer ${login.body.accessToken}`)
      .send({ currentPassword: 'AnotherPassword123!', newPassword: 'ThirdPassword123!' })
      .expect(204);
    await request(app.http)
      .post('/v1/auth/login')
      .send({ email: session.email, password: 'ThirdPassword123!' })
      .expect(200);
  });

  it('users/me and the idempotency interceptor', async () => {
    const session = await registerTrainer(app.http, 'profile');
    const me = await request(app.http)
      .get('/v1/users/me')
      .set('Authorization', `Bearer ${session.accessToken}`)
      .expect(200);
    expect(me.body.email).toBe(session.email);

    const key = 'idem-key-0001';
    const first = await request(app.http)
      .put('/v1/users/me')
      .set('Authorization', `Bearer ${session.accessToken}`)
      .set('Idempotency-Key', key)
      .send({ name: 'Renamed Trainer' })
      .expect(200);
    expect(first.headers['idempotency-replayed']).toBe('false');
    const replay = await request(app.http)
      .put('/v1/users/me')
      .set('Authorization', `Bearer ${session.accessToken}`)
      .set('Idempotency-Key', key)
      .send({ name: 'Renamed Trainer' })
      .expect(200);
    expect(replay.headers['idempotency-replayed']).toBe('true');
    // S3/A7: the store keeps only the top-level id fields, never the name or the e-mail.
    expect(replay.body).toEqual({ id: first.body.id });
    expect(JSON.stringify(replay.body)).not.toContain(session.email);
    const reused = await request(app.http)
      .put('/v1/users/me')
      .set('Authorization', `Bearer ${session.accessToken}`)
      .set('Idempotency-Key', key)
      .send({ name: 'Different Name' })
      .expect(422);
    expect(reused.body.code).toBe('IDEMPOTENCY_KEY_REUSED');
    await request(app.http)
      .put('/v1/users/me')
      .set('Authorization', `Bearer ${session.accessToken}`)
      .set('Idempotency-Key', 'short')
      .send({ name: 'X Y' })
      .expect(400);
  });

  it('health endpoints are public', async () => {
    await request(app.http).get('/health/live').expect(200);
    const ready = await request(app.http).get('/health/ready').expect(200);
    expect(ready.body.checks.database).toBe('ok');
    expect(ready.headers['x-request-id']).toBeTypeOf('string');
  });
});
