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
import { HOUR_MS, newEmail, signUp, tokenOf } from './auth-mail-helpers';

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
    expect(pending.passwordHash).toMatch(/^\$argon2id\$/);
    expect(await db.owner.user.count({ where: { email } })).toBe(0);
    const message = mailTo(email, 'register-confirm');
    expect(message?.data.url).toMatch(/^http:\/\/localhost:4321\/confirm-registration\?token=/);
    const token = tokenOf(message);
    expect(Buffer.from(token, 'base64url')).toHaveLength(32);
    // Only the hash of the token is in the database.
    expect(pending.tokenHash).toBe(sha256(token));

    const confirmed = await request(app.http)
      .post('/v1/auth/register/confirm')
      .send({ token })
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

    // The password of the sign-up works for the login.
    await request(app.http)
      .post('/v1/auth/login')
      .send({ email, password: 'StrongPassword123!' })
      .expect(200);

    // A used token gives the same 404 as an unknown token.
    const used = await request(app.http)
      .post('/v1/auth/register/confirm')
      .send({ token })
      .expect(404);
    expect(used.body.code).toBe('REGISTRATION_TOKEN_INVALID');
    const unknown = await request(app.http)
      .post('/v1/auth/register/confirm')
      .send({ token: randomBytes(32).toString('base64url') })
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
      .send({ token })
      .expect(404);
    expect(response.body.code).toBe('REGISTRATION_TOKEN_INVALID');
    expect(await db.owner.user.count({ where: { email } })).toBe(0);
  });

  it('accepts only one of two concurrent confirmations of one token', async () => {
    const email = newEmail('race');
    await request(app.http).post('/v1/auth/register').send(signUp(email)).expect(202);
    const token = await plantRegistrationToken(db, email);
    const results = await Promise.all(
      [0, 1, 2].map(() => request(app.http).post('/v1/auth/register/confirm').send({ token })),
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
        passwordHash: 'x',
        acceptedTermsVersion: '2026-10',
        tokenHash: sha256(token),
        expiresAt: new Date(Date.now() + HOUR_MS),
      },
    });
    const response = await request(app.http)
      .post('/v1/auth/register/confirm')
      .send({ token })
      .expect(404);
    expect(response.body.code).toBe('REGISTRATION_TOKEN_INVALID');
    expect(await db.owner.user.count({ where: { email: existing.email } })).toBe(1);
    expect(await db.owner.pendingRegistration.count({ where: { email: existing.email } })).toBe(0);
  });

  it('a second sign-up keeps the id of the row and replaces the data', async () => {
    const email = newEmail('again');
    await request(app.http).post('/v1/auth/register').send(signUp(email, 'Primeiro')).expect(202);
    const first = await db.owner.pendingRegistration.findUniqueOrThrow({ where: { email } });
    await request(app.http).post('/v1/auth/register').send(signUp(email, 'Segundo')).expect(202);
    const second = await db.owner.pendingRegistration.findUniqueOrThrow({ where: { email } });
    expect(second.id).toBe(first.id);
    expect(second.name).toBe('Segundo');
    expect(second.expiresAt.getTime()).toBeGreaterThanOrEqual(first.expiresAt.getTime());
  });

  it('a sign-up of an expired row removes the old token first', async () => {
    const email = newEmail('stale');
    await request(app.http).post('/v1/auth/register').send(signUp(email)).expect(202);
    const oldToken = await plantRegistrationToken(db, email);
    await db.owner.pendingRegistration.update({
      where: { email },
      data: { expiresAt: new Date(Date.now() - 1000) },
    });
    // The inline queue writes a new token at once; the old token must not become valid again.
    await request(app.http).post('/v1/auth/register').send(signUp(email)).expect(202);
    const row = await db.owner.pendingRegistration.findUniqueOrThrow({ where: { email } });
    expect(row.tokenHash).not.toBe(sha256(oldToken));
    await request(app.http).post('/v1/auth/register/confirm').send({ token: oldToken }).expect(404);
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

  it('validates the body of the confirmation', async () => {
    const response = await request(app.http)
      .post('/v1/auth/register/confirm')
      .send({ token: 'short' })
      .expect(400);
    expect(response.body.code).toBe('VALIDATION_FAILED');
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
