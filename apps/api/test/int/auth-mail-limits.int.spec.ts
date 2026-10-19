import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { MAIL_PORT } from '../../src/auth/mail.port';
import type { MailMessage } from '../../src/auth/mail.port';
import { createTestApp, createTestDatabase, withInlineAuthMail } from './harness';
import type { TestApp, TestDatabase } from './harness';
import { newEmail, signUp } from './auth-mail-helpers';

/**
 * P2-S3 (patch 2, wave C): the limits of the auth e-mails. The API configuration of a test file is read
 * one time, so this file has its own low limits. `trust proxy` is 1, so the last `X-Forwarded-For` value is
 * the address of the client (nginx writes it in production).
 */
describe('limits of the auth e-mails (P2-S3)', () => {
  let db: TestDatabase;
  let app: TestApp;
  const sent: MailMessage[] = [];

  beforeAll(async () => {
    db = await createTestDatabase();
    app = await createTestApp(db, {
      env: { AUTH_MAIL_IP_DAILY_LIMIT: '2', AUTH_MAIL_GLOBAL_HOURLY_LIMIT: '4' },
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

  const register = (email: string, ip: string) =>
    request(app.http)
      .post('/v1/auth/register')
      .set('X-Forwarded-For', ip)
      .send(signUp(email))
      .expect(202, { status: 'CONFIRMATION_SENT' });

  it('over the daily limit of an IP address: 202, no pending row, and no e-mail', async () => {
    const ip = '203.0.113.10';
    const [first, second, third] = [newEmail('ip-a'), newEmail('ip-b'), newEmail('ip-c')];
    await register(first, ip);
    await register(second, ip);
    await register(third, ip);
    expect(sent.map((message) => message.to)).toEqual([first, second]);
    expect(await db.owner.pendingRegistration.count({ where: { email: third } })).toBe(0);
    // The forgot-password route shares the counter of the address.
    await request(app.http)
      .post('/v1/auth/password/forgot')
      .set('X-Forwarded-For', ip)
      .send({ email: first })
      .expect(202);
    expect(sent).toHaveLength(2);
    // A different address has its own counter.
    const other = newEmail('ip-d');
    await register(other, '198.51.100.20');
    expect(sent.at(-1)?.to).toBe(other);
  });

  it('over the hourly limit of the platform: 202 and no e-mail', async () => {
    // The first test sent 3 e-mails of the limit of 4.
    const last = newEmail('global-a');
    await register(last, '192.0.2.1');
    expect(sent.at(-1)?.to).toBe(last);
    const over = newEmail('global-b');
    await register(over, '192.0.2.2');
    expect(sent.find((message) => message.to === over)).toBeUndefined();
    // The row waits; a later e-mail in a new hour can still confirm it.
    expect(await db.owner.pendingRegistration.count({ where: { email: over } })).toBe(1);
  });
});
