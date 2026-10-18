import request from 'supertest';
import { expect } from 'vitest';
import type { OffsetClock, TestApp } from './harness';

export interface PlatformSession {
  accessToken: string;
  userId: string;
  secret: string;
}

/**
 * Logs a platform user in. The first login runs the MFA setup (403 `MFA_REQUIRED`), a later login verifies
 * the code. The API refuses a second use of one TOTP step (review S4), so a later login moves `clock` to the
 * next step. The app under test must use `clock` as its `Clock`.
 */
export async function loginPlatform(
  http: TestApp['http'],
  clock: OffsetClock,
  email: string,
  password: string,
  secret?: string,
): Promise<PlatformSession> {
  const login = await request(http).post('/v1/auth/login').send({ email, password });
  if (login.status === 403) {
    expect(login.body.code).toBe('MFA_REQUIRED');
    const setup = await request(http)
      .post('/v1/auth/mfa/setup')
      .set('Authorization', `Bearer ${login.body.mfaToken}`)
      .expect(200);
    const enabled = await request(http)
      .post('/v1/auth/mfa/enable')
      .set('Authorization', `Bearer ${login.body.mfaToken}`)
      .send({ code: await clock.totp(setup.body.secret) })
      .expect(200);
    return {
      accessToken: enabled.body.accessToken,
      userId: enabled.body.user.id,
      secret: setup.body.secret,
    };
  }
  expect(login.status).toBe(200);
  expect(login.body.mfaRequired).toBe(true);
  if (!secret) throw new Error('secret is required for a second login');
  clock.nextTotpStep();
  const verified = await request(http)
    .post('/v1/auth/mfa/verify')
    .send({ mfaToken: login.body.mfaToken, code: await clock.totp(secret) })
    .expect(200);
  return { accessToken: verified.body.accessToken, userId: verified.body.user.id, secret };
}
