import { createHash, randomBytes } from 'node:crypto';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { MAIL_PORT } from '../../src/auth/mail.port';
import type { MailMessage } from '../../src/auth/mail.port';
import { REGISTER_FLOOR_MS } from '../../src/auth/auth.service';
import { TenantKeyService } from '../../src/crypto/tenant-key.service';
import {
  cookieFrom,
  createTestApp,
  createTestDatabase,
  plantRegistrationToken,
  registerTrainer,
  withInlineAuthMail,
} from './harness';
import type { TestApp, TestDatabase } from './harness';
import { CONFIRM_PASSWORD, HOUR_MS, newEmail, signUp, tokenOf } from './auth-mail-helpers';

const sha256 = (value: string): string => createHash('sha256').update(value).digest('hex');

/** Review S8 and section 16.4: the sign-up with the e-mail confirmation. */
const shared: { db: TestDatabase } = { db: undefined as unknown as TestDatabase };

beforeAll(async () => {
  shared.db = await createTestDatabase();
});

afterAll(async () => {
  await shared.db?.drop();
});

describe('registration with e-mail confirmation (S8)', () => {
  let db: TestDatabase;
  let app: TestApp;
  const sent: MailMessage[] = [];

  beforeAll(async () => {
    db = shared.db;
    app = await createTestApp(db, {
      override: (builder) =>
        withInlineAuthMail(builder)
          .overrideProvider(MAIL_PORT)
          .useValue({ send: async (message: MailMessage) => void sent.push(message) }),
    });
  });

  afterAll(async () => {
    await app.close();
  });

  const mailTo = (email: string, template: MailMessage['template']): MailMessage | undefined =>
    sent.filter((message) => message.to === email && message.template === template).at(-1);

  it('answers 202 with the same body and about the same time for a new and a known e-mail', async () => {
    const known = await registerTrainer(app.http, 'known');
    const timed = async (email: string) => {
      const started = process.hrtime.bigint();
      const response = await request(app.http).post('/v1/auth/register').send(signUp(email));
      return { response, ms: Number(process.hrtime.bigint() - started) / 1e6 };
    };
    // Warm the two paths once, so that the first measure does not include the cold path.
    await timed(newEmail('warm'));
    await timed(known.email);
    const fresh = await timed(newEmail('fresh'));
    const again = await timed(known.email);
    for (const result of [fresh, again]) {
      expect(result.response.status).toBe(202);
      expect(result.response.body).toEqual({ status: 'CONFIRMATION_SENT' });
      expect(result.ms).toBeGreaterThanOrEqual(REGISTER_FLOOR_MS);
      expect(cookieFrom(result.response, 'pl_refresh')).toBeUndefined();
    }
    expect(fresh.response.text).toBe(again.response.text);
    expect(Object.keys(fresh.response.headers).sort()).toEqual(
      Object.keys(again.response.headers).sort(),
    );
    expect(Math.abs(fresh.ms - again.ms)).toBeLessThan(150);
    // The known e-mail gets a notice with the link of the forgot-password page, and no second account.
    expect(mailTo(known.email, 'register-notice')?.data.url).toBe(
      'http://localhost:4321/reset-password',
    );
    expect(await db.owner.user.count({ where: { email: known.email } })).toBe(1);
    expect(await db.owner.pendingRegistration.count({ where: { email: known.email } })).toBe(0);
  });

  it('confirms with the e-mailed token: creates the tenant and the user, and opens the session', async () => {
    const email = newEmail('confirm');
    await request(app.http)
      .post('/v1/auth/register')
      .send({ ...signUp(email), tenantName: 'Studio Nova' })
      .expect(202);
    const pending = await db.owner.pendingRegistration.findUniqueOrThrow({ where: { email } });
    // Wave C: the sign-up keeps no password. The person chooses it on the confirmation page.
    expect(pending).not.toHaveProperty('passwordHash');
    expect(await db.owner.user.count({ where: { email } })).toBe(0);
    const message = mailTo(email, 'register-confirm');
    // P2-S2: the token is in the fragment of the link.
    expect(message?.data.url).toMatch(/^http:\/\/localhost:4321\/confirm-registration#token=/);
    const token = tokenOf(message);
    expect(Buffer.from(token, 'base64url')).toHaveLength(32);
    // Only the hash of the token is in the database.
    expect(pending.tokenHash).toBe(sha256(token));

    const confirmed = await request(app.http)
      .post('/v1/auth/register/confirm')
      .send({ token, password: CONFIRM_PASSWORD })
      .expect(200);
    expect(confirmed.body.accessToken).toBeTypeOf('string');
    expect(confirmed.body.user.email).toBe(email);
    expect(
      confirmed.body.user.memberships.map((m: { roleKey: string }) => m.roleKey).sort(),
    ).toEqual(['TENANT_OWNER', 'TRAINER']);
    expect(confirmed.body.user.memberships[0].tenantName).toBe('Studio Nova');
    expect(String(confirmed.headers['set-cookie'])).toMatch(/pl_refresh=.*HttpOnly/);
    expect(await db.owner.pendingRegistration.count({ where: { email } })).toBe(0);
    const audit = await db.owner.auditLog.findFirstOrThrow({
      where: { actorId: confirmed.body.user.id, action: 'auth.register' },
    });
    expect(audit.reason).toBe('terms:2026-10');

    // The password of the confirmation page works for the login.
    await request(app.http)
      .post('/v1/auth/login')
      .send({ email, password: CONFIRM_PASSWORD })
      .expect(200);

    // A used token gives the same 404 as an unknown token.
    const used = await request(app.http)
      .post('/v1/auth/register/confirm')
      .send({ token, password: CONFIRM_PASSWORD })
      .expect(404);
    expect(used.body.code).toBe('REGISTRATION_TOKEN_INVALID');
    const unknown = await request(app.http)
      .post('/v1/auth/register/confirm')
      .send({ token: randomBytes(32).toString('base64url'), password: CONFIRM_PASSWORD })
      .expect(404);
    expect(unknown.body.code).toBe('REGISTRATION_TOKEN_INVALID');
    expect(unknown.body.detail).toBe(used.body.detail);
  });

  it('refuses an expired token', async () => {
    const email = newEmail('expired');
    await request(app.http).post('/v1/auth/register').send(signUp(email)).expect(202);
    const token = await plantRegistrationToken(db, email);
    await db.owner.pendingRegistration.update({
      where: { email },
      data: { expiresAt: new Date(Date.now() - 1000) },
    });
    const response = await request(app.http)
      .post('/v1/auth/register/confirm')
      .send({ token, password: CONFIRM_PASSWORD })
      .expect(404);
    expect(response.body.code).toBe('REGISTRATION_TOKEN_INVALID');
    expect(await db.owner.user.count({ where: { email } })).toBe(0);
  });

  it('accepts only one of two concurrent confirmations of one token', async () => {
    const email = newEmail('race');
    await request(app.http).post('/v1/auth/register').send(signUp(email)).expect(202);
    const token = await plantRegistrationToken(db, email);
    const results = await Promise.all(
      [0, 1, 2].map(() =>
        request(app.http)
          .post('/v1/auth/register/confirm')
          .send({ token, password: CONFIRM_PASSWORD }),
      ),
    );
    expect(results.map((result) => result.status).sort()).toEqual([200, 404, 404]);
    expect(await db.owner.user.count({ where: { email } })).toBe(1);
    expect(await db.owner.membership.count({ where: { user: { email } } })).toBe(2);
  });

  it('refuses a token when the e-mail has an account now', async () => {
    const existing = await registerTrainer(app.http, 'taken');
    const token = randomBytes(32).toString('base64url');
    await db.owner.pendingRegistration.create({
      data: {
        email: existing.email,
        name: 'Outra pessoa',
        acceptedTermsVersion: '2026-10',
        tokenHash: sha256(token),
        expiresAt: new Date(Date.now() + HOUR_MS),
      },
    });
    const response = await request(app.http)
      .post('/v1/auth/register/confirm')
      .send({ token, password: CONFIRM_PASSWORD })
      .expect(404);
    expect(response.body.code).toBe('REGISTRATION_TOKEN_INVALID');
    expect(await db.owner.user.count({ where: { email: existing.email } })).toBe(1);
    expect(await db.owner.pendingRegistration.count({ where: { email: existing.email } })).toBe(0);
  });

  it('a sign-up of an expired row takes the new data and removes the old tokens', async () => {
    const email = newEmail('stale');
    await request(app.http).post('/v1/auth/register').send(signUp(email, 'Primeiro')).expect(202);
    const oldToken = await plantRegistrationToken(db, email);
    const first = await db.owner.pendingRegistration.update({
      where: { email },
      data: { expiresAt: new Date(Date.now() - 1000) },
    });
    // The inline queue writes a new token at once; the old token must not become valid again.
    await request(app.http).post('/v1/auth/register').send(signUp(email, 'Segundo')).expect(202);
    const row = await db.owner.pendingRegistration.findUniqueOrThrow({ where: { email } });
    expect(row.id).toBe(first.id);
    expect(row.name).toBe('Segundo');
    expect(row.expiresAt.getTime()).toBeGreaterThan(Date.now());
    expect(row.tokenHash).not.toBe(sha256(oldToken));
    expect(row.previousTokenHash).toBeNull();
    await request(app.http)
      .post('/v1/auth/register/confirm')
      .send({ token: oldToken, password: CONFIRM_PASSWORD })
      .expect(404);
  });

  it('P2-S1: a second sign-up of an open row keeps the data of the first sign-up', async () => {
    const email = newEmail('victim');
    await request(app.http)
      .post('/v1/auth/register')
      .send({ ...signUp(email, 'Vitima Real'), tenantName: 'Studio da Vitima' })
      .expect(202);
    const before = await db.owner.pendingRegistration.findUniqueOrThrow({ where: { email } });
    const victimToken = tokenOf(mailTo(email, 'register-confirm'));
    const mailsBefore = sent.filter((message) => message.to === email).length;
    // The attacker registers the same e-mail before the victim opens the link.
    await request(app.http)
      .post('/v1/auth/register')
      .send({ ...signUp(email, 'Atacante'), tenantName: 'Studio do Atacante' })
      .expect(202, { status: 'CONFIRMATION_SENT' });
    const after = await db.owner.pendingRegistration.findUniqueOrThrow({ where: { email } });
    expect(after.id).toBe(before.id);
    expect(after.name).toBe('Vitima Real');
    expect(after.tenantName).toBe('Studio da Vitima');
    expect(after.acceptedTermsVersion).toBe(before.acceptedTermsVersion);
    // LGPD: the second sign-up does not extend the time that the personal data stays.
    expect(after.expiresAt.getTime()).toBe(before.expiresAt.getTime());
    // The only effect: the e-mail goes again to the address.
    expect(sent.filter((message) => message.to === email).length).toBe(mailsBefore + 1);

    const confirmed = await request(app.http)
      .post('/v1/auth/register/confirm')
      .send({ token: victimToken, password: 'VictimPassword123!' })
      .expect(200);
    expect(confirmed.body.user.name).toBe('Vitima Real');
    expect(confirmed.body.user.memberships[0].tenantName).toBe('Studio da Vitima');
  });

  it('P2-A5: a second e-mail of the job keeps the first link valid', async () => {
    const email = newEmail('resend');
    await request(app.http).post('/v1/auth/register').send(signUp(email)).expect(202);
    const first = tokenOf(mailTo(email, 'register-confirm'));
    // The job sends the confirmation e-mail again (a second sign-up in a new window).
    await request(app.http).post('/v1/auth/register').send(signUp(email)).expect(202);
    const second = tokenOf(mailTo(email, 'register-confirm'));
    expect(second).not.toBe(first);
    await request(app.http)
      .post('/v1/auth/register/confirm')
      .send({ token: first, password: 'FirstLinkPassword1!' })
      .expect(200);
    // The claim deletes the row: the second link does not work after the confirmation.
    await request(app.http)
      .post('/v1/auth/register/confirm')
      .send({ token: second, password: 'FirstLinkPassword1!' })
      .expect(404);
  });

  it('creates the user and the tenant in one transaction: a failure leaves no user', async () => {
    const email = newEmail('atomic');
    await request(app.http).post('/v1/auth/register').send(signUp(email)).expect(202);
    const token = await plantRegistrationToken(db, email);
    const keys = app.app.get(TenantKeyService);
    const spy = vi
      .spyOn(keys, 'createForTenant')
      .mockRejectedValueOnce(new Error('tenant key failure (test)'));
    try {
      await request(app.http)
        .post('/v1/auth/register/confirm')
        .send({ token, password: 'AtomicPassword123!' })
        .expect(500);
    } finally {
      spy.mockRestore();
    }
    expect(await db.owner.user.count({ where: { email } })).toBe(0);
    // The claim is in the same transaction: the link still works after the failure.
    expect(await db.owner.pendingRegistration.count({ where: { email } })).toBe(1);
    const confirmed = await request(app.http)
      .post('/v1/auth/register/confirm')
      .send({ token, password: 'AtomicPassword123!' })
      .expect(200);
    expect(confirmed.body.user.tenantId).toBeTypeOf('string');
  });

  it('validates the body of the confirmation: the token and the password rule', async () => {
    const token = randomBytes(32).toString('base64url');
    for (const body of [
      { token: 'short', password: CONFIRM_PASSWORD },
      { token },
      { token, password: 'short' },
      { token, password: 'x'.repeat(129) },
    ]) {
      const response = await request(app.http)
        .post('/v1/auth/register/confirm')
        .send(body)
        .expect(400);
      expect(response.body.code).toBe('VALIDATION_FAILED');
    }
  });

  it('P2-S6: refuses a terms version that is not the current version', async () => {
    const email = newEmail('terms');
    const old = await request(app.http)
      .post('/v1/auth/register')
      .send({ ...signUp(email), acceptedTermsVersion: '2025-01' })
      .expect(409);
    expect(old.body.code).toBe('TERMS_VERSION_MISMATCH');
    const long = await request(app.http)
      .post('/v1/auth/register')
      .send({ ...signUp(email), acceptedTermsVersion: 'v'.repeat(33) })
      .expect(400);
    expect(long.body.code).toBe('VALIDATION_FAILED');
    expect(await db.owner.pendingRegistration.count({ where: { email } })).toBe(0);
    expect(mailTo(email, 'register-confirm')).toBeUndefined();
  });

  it('the sign-up ignores a password field (the password comes with the confirmation)', async () => {
    const email = newEmail('nopassword');
    await request(app.http)
      .post('/v1/auth/register')
      .send({ ...signUp(email), password: 'IgnoredPassword123!' })
      .expect(202);
    const token = tokenOf(mailTo(email, 'register-confirm'));
    await request(app.http)
      .post('/v1/auth/register/confirm')
      .send({ token, password: CONFIRM_PASSWORD })
      .expect(200);
    await request(app.http)
      .post('/v1/auth/login')
      .send({ email, password: 'IgnoredPassword123!' })
      .expect(401);
  });

  it('P2-S4: the preview shows the e-mail of the token, opens no session, and changes nothing', async () => {
    const email = newEmail('preview');
    await request(app.http).post('/v1/auth/register').send(signUp(email)).expect(202);
    const token = tokenOf(mailTo(email, 'register-confirm'));
    const before = await db.owner.pendingRegistration.findUniqueOrThrow({ where: { email } });
    const preview = await request(app.http)
      .post('/v1/auth/register/preview')
      .send({ token })
      .expect(200);
    expect(preview.body).toEqual({ email });
    expect(preview.headers['set-cookie']).toBeUndefined();
    expect(await db.owner.pendingRegistration.findUniqueOrThrow({ where: { email } })).toEqual(
      before,
    );
    expect(await db.owner.user.count({ where: { email } })).toBe(0);
    const unknown = await request(app.http)
      .post('/v1/auth/register/preview')
      .send({ token: randomBytes(32).toString('base64url') })
      .expect(404);
    expect(unknown.body.code).toBe('REGISTRATION_TOKEN_INVALID');
    await request(app.http)
      .post('/v1/auth/register/confirm')
      .send({ token, password: CONFIRM_PASSWORD })
      .expect(200);
    // A used token gives the same 404 as an unknown token.
    const used = await request(app.http)
      .post('/v1/auth/register/preview')
      .send({ token })
      .expect(404);
    expect(used.body.code).toBe(unknown.body.code);
    expect(used.body.detail).toBe(unknown.body.detail);
  });

  it('item 9: the notice of a known e-mail links to the forgot-password page and makes no token', async () => {
    const known = await registerTrainer(app.http, 'notice');
    await request(app.http).post('/v1/auth/register').send(signUp(known.email)).expect(202);
    const notice = mailTo(known.email, 'register-notice');
    expect(notice?.data).toEqual({ url: 'http://localhost:4321/reset-password' });
    expect(await db.owner.passwordResetToken.count({ where: { userId: known.userId } })).toBe(0);
  });
});

/**
 * With the job runner off (the default in tests) and the real queue, the routes still answer 202
 * (graceful degradation). The second app uses the database of the first suite: the API configuration of a
 * test file is read one time.
 */
describe('registration without the job runner', () => {
  let app: TestApp;
  const sent: MailMessage[] = [];

  beforeAll(async () => {
    app = await createTestApp(shared.db, {
      override: (builder) =>
        builder
          .overrideProvider(MAIL_PORT)
          .useValue({ send: async (message: MailMessage) => void sent.push(message) }),
    });
  });

  afterAll(async () => {
    await app.close();
  });

  it('answers 202 for register and forgot, keeps the pending row, and sends no e-mail', async () => {
    const email = newEmail('nojobs');
    await request(app.http)
      .post('/v1/auth/register')
      .send(signUp(email))
      .expect(202, { status: 'CONFIRMATION_SENT' });
    await request(app.http).post('/v1/auth/password/forgot').send({ email }).expect(202);
    const row = await shared.db.owner.pendingRegistration.findUniqueOrThrow({ where: { email } });
    expect(row.tokenHash).toBeNull();
    expect(sent).toEqual([]);
  });
});
