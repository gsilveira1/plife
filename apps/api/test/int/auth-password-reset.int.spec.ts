import { createHash, randomBytes } from 'node:crypto';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { MAIL_PORT } from '../../src/auth/mail.port';
import type { MailMessage } from '../../src/auth/mail.port';
import { createTestApp, createTestDatabase, registerTrainer, withInlineAuthMail } from './harness';
import type { TestApp, TestDatabase } from './harness';
import { HOUR_MS, tokenOf } from './auth-mail-helpers';

const sha256 = (value: string): string => createHash('sha256').update(value).digest('hex');

/**
 * Patch 2, wave C (item 13): the reset token is single use also with concurrent requests. A new reset
 * token makes the older open tokens of the user invalid, and a password change removes the open tokens.
 */
describe('password reset tokens', () => {
  let db: TestDatabase;
  let app: TestApp;
  const sent: MailMessage[] = [];

  beforeAll(async () => {
    db = await createTestDatabase();
    app = await createTestApp(db, {
      override: (builder) =>
        withInlineAuthMail(builder)
          .overrideProvider(MAIL_PORT)
          .useValue({ send: async (message: MailMessage) => void sent.push(message) }),
    });
  });

  afterAll(async () => {
    await app.close();
    await db.drop();
  });

  const lastResetToken = (email: string): string =>
    tokenOf(
      sent
        .filter((message) => message.to === email && message.template === 'password-reset')
        .at(-1),
    );

  const forgot = (email: string) =>
    request(app.http).post('/v1/auth/password/forgot').send({ email }).expect(202);

  const openTokens = async (userId: string): Promise<number> =>
    db.owner.passwordResetToken.count({ where: { userId, usedAt: null } });

  it('accepts only one of two parallel resets with one token', async () => {
    const session = await registerTrainer(app.http, 'reset-race');
    await forgot(session.email);
    const token = lastResetToken(session.email);
    const passwords = ['RacePasswordAlpha1!', 'RacePasswordBravo2!'];
    const results = await Promise.all(
      passwords.map((password) =>
        request(app.http).post('/v1/auth/password/reset').send({ token, password }),
      ),
    );
    expect(results.map((result) => result.status).sort()).toEqual([204, 404]);
    // Only the password of the request that won the claim works.
    const logins = await Promise.all(
      passwords.map((password) =>
        request(app.http).post('/v1/auth/login').send({ email: session.email, password }),
      ),
    );
    expect(logins.map((login) => login.status).sort()).toEqual([200, 401]);
    const winner = results.findIndex((result) => result.status === 204);
    expect(logins[winner]?.status).toBe(200);
    expect(
      await db.owner.auditLog.count({
        where: { actorId: session.userId, action: 'auth.password_reset' },
      }),
    ).toBe(1);
  });

  it('a new reset token makes the older open tokens of the user invalid', async () => {
    const session = await registerTrainer(app.http, 'reset-newer');
    await forgot(session.email);
    const first = lastResetToken(session.email);
    await forgot(session.email);
    const second = lastResetToken(session.email);
    expect(second).not.toBe(first);
    expect(await openTokens(session.userId)).toBe(1);
    await request(app.http)
      .post('/v1/auth/password/reset')
      .send({ token: first, password: 'OlderLinkPassword1!' })
      .expect(404);
    await request(app.http)
      .post('/v1/auth/password/reset')
      .send({ token: second, password: 'NewerLinkPassword1!' })
      .expect(204);
  });

  it('a reset removes the other open tokens of the user', async () => {
    const session = await registerTrainer(app.http, 'reset-cleanup');
    await forgot(session.email);
    const token = lastResetToken(session.email);
    // A second open token (for example from an e-mail that was in transit).
    const other = randomBytes(32).toString('base64url');
    await db.owner.passwordResetToken.create({
      data: {
        userId: session.userId,
        tokenHash: sha256(other),
        expiresAt: new Date(Date.now() + HOUR_MS),
      },
    });
    await request(app.http)
      .post('/v1/auth/password/reset')
      .send({ token, password: 'CleanupPassword12!' })
      .expect(204);
    expect(await openTokens(session.userId)).toBe(0);
    await request(app.http)
      .post('/v1/auth/password/reset')
      .send({ token: other, password: 'AttackerPassword1!' })
      .expect(404);
  });

  it('a password change removes the open reset tokens', async () => {
    const session = await registerTrainer(app.http, 'reset-change');
    await forgot(session.email);
    const token = lastResetToken(session.email);
    await request(app.http)
      .put('/v1/auth/password')
      .set('Authorization', `Bearer ${session.accessToken}`)
      .send({ currentPassword: session.password, newPassword: 'ChangedPassword12!' })
      .expect(204);
    expect(await openTokens(session.userId)).toBe(0);
    await request(app.http)
      .post('/v1/auth/password/reset')
      .send({ token, password: 'AttackerPassword1!' })
      .expect(404);
  });
});
