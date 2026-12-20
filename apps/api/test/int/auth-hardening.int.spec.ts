import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { MAIL_PORT } from '../../src/auth/mail.port';
import type { MailMessage } from '../../src/auth/mail.port';
import { Clock } from '../../src/common/clock';
import {
  OffsetClock,
  createTestApp,
  createTestDatabase,
  registerTrainer,
  withInlineAuthMail,
} from './harness';
import type { TestApp, TestDatabase, TrainerSession } from './harness';

const STEP_MS = 30_000;
const LOCK_MS = 15 * 60_000;
const sent: MailMessage[] = [];

describe('auth hardening (review findings S4 and S8)', () => {
  const clock = new OffsetClock();
  let db: TestDatabase;
  let app: TestApp;

  /** Code of the TOTP step of the API clock. */
  const codeNow = (secret: string): Promise<string> => clock.totp(secret);

  /** Moves the API clock to the next TOTP step. */
  const nextStep = (): void => clock.nextTotpStep();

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

  async function trainerWithMfa(prefix: string): Promise<TrainerSession & { secret: string }> {
    const session = await registerTrainer(app.http, prefix);
    const setup = await request(app.http)
      .post('/v1/auth/mfa/setup')
      .set('Authorization', `Bearer ${session.accessToken}`)
      .send({ password: session.password })
      .expect(200);
    const secret: string = setup.body.secret;
    await request(app.http)
      .post('/v1/auth/mfa/enable')
      .set('Authorization', `Bearer ${session.accessToken}`)
      .send({ code: await codeNow(secret) })
      .expect(200);
    nextStep();
    return { ...session, secret };
  }

  async function mfaTokenOf(session: TrainerSession): Promise<string> {
    const login = await request(app.http)
      .post('/v1/auth/login')
      .send({ email: session.email, password: session.password })
      .expect(200);
    expect(login.body.mfaRequired).toBe(true);
    return login.body.mfaToken as string;
  }

  /** A six-digit code that is not the code of the current step. */
  async function wrongCode(secret: string): Promise<string> {
    const right = await codeNow(secret);
    return right === '000000' ? '111111' : '000000';
  }

  it('S4: locks MFA after 5 wrong codes for 15 minutes, also for the right code', async () => {
    const session = await trainerWithMfa('mfa-lock');
    const mfaToken = await mfaTokenOf(session);
    for (let i = 0; i < 4; i += 1) {
      const response = await request(app.http)
        .post('/v1/auth/mfa/verify')
        .send({ mfaToken, code: await wrongCode(session.secret) })
        .expect(401);
      expect(response.body.code).toBe('MFA_INVALID');
    }
    const locked = await request(app.http)
      .post('/v1/auth/mfa/verify')
      .send({ mfaToken, code: await wrongCode(session.secret) })
      .expect(429);
    expect(locked.body.code).toBe('ACCOUNT_LOCKED');
    expect(locked.headers['retry-after']).toBeDefined();

    // A second login token does not open a new window of attempts.
    const another = await mfaTokenOf(session);
    const stillLocked = await request(app.http)
      .post('/v1/auth/mfa/verify')
      .send({ mfaToken: another, code: await codeNow(session.secret) })
      .expect(429);
    expect(stillLocked.body.code).toBe('ACCOUNT_LOCKED');

    const audit = await db.owner.auditLog.findMany({
      where: { actorId: session.userId, action: 'auth.mfa_locked' },
    });
    expect(audit).toHaveLength(1);

    clock.offsetMs += LOCK_MS + STEP_MS;
    const after = await mfaTokenOf(session);
    await request(app.http)
      .post('/v1/auth/mfa/verify')
      .send({ mfaToken: after, code: await codeNow(session.secret) })
      .expect(200);
  });

  it('S4: a correct code resets the failure counter', async () => {
    const session = await trainerWithMfa('mfa-reset');
    let mfaToken = await mfaTokenOf(session);
    for (let i = 0; i < 4; i += 1) {
      await request(app.http)
        .post('/v1/auth/mfa/verify')
        .send({ mfaToken, code: await wrongCode(session.secret) })
        .expect(401);
    }
    await request(app.http)
      .post('/v1/auth/mfa/verify')
      .send({ mfaToken, code: await codeNow(session.secret) })
      .expect(200);
    const row = await db.owner.user.findUniqueOrThrow({ where: { id: session.userId } });
    expect(row.failedMfaAttempts).toBe(0);
    expect(row.mfaLockedUntil).toBeNull();

    nextStep();
    mfaToken = await mfaTokenOf(session);
    for (let i = 0; i < 4; i += 1) {
      await request(app.http)
        .post('/v1/auth/mfa/verify')
        .send({ mfaToken, code: await wrongCode(session.secret) })
        .expect(401);
    }
    await request(app.http)
      .post('/v1/auth/mfa/verify')
      .send({ mfaToken, code: await codeNow(session.secret) })
      .expect(200);
  });

  it('S4: refuses a second use of the same TOTP step (replay)', async () => {
    const session = await trainerWithMfa('mfa-replay');
    const code = await codeNow(session.secret);
    const first = await mfaTokenOf(session);
    await request(app.http).post('/v1/auth/mfa/verify').send({ mfaToken: first, code }).expect(200);
    const second = await mfaTokenOf(session);
    const replay = await request(app.http)
      .post('/v1/auth/mfa/verify')
      .send({ mfaToken: second, code })
      .expect(401);
    expect(replay.body.code).toBe('MFA_INVALID');

    nextStep();
    const third = await mfaTokenOf(session);
    const next = await codeNow(session.secret);
    await request(app.http)
      .post('/v1/auth/mfa/verify')
      .send({ mfaToken: third, code: next })
      .expect(200);
  });

  it('S4: two parallel uses of one code give exactly one session', async () => {
    const session = await trainerWithMfa('mfa-race');
    const tokens = await Promise.all([mfaTokenOf(session), mfaTokenOf(session)]);
    const code = await codeNow(session.secret);
    const results = await Promise.all(
      tokens.map((mfaToken) =>
        request(app.http).post('/v1/auth/mfa/verify').send({ mfaToken, code }),
      ),
    );
    expect(results.map((r) => r.status).sort()).toEqual([200, 401]);
  });

  it('S4: the code of mfa/enable cannot be used again for the login', async () => {
    const session = await registerTrainer(app.http, 'mfa-enable-replay');
    const setup = await request(app.http)
      .post('/v1/auth/mfa/setup')
      .set('Authorization', `Bearer ${session.accessToken}`)
      .send({ password: session.password })
      .expect(200);
    const code = await codeNow(setup.body.secret);
    await request(app.http)
      .post('/v1/auth/mfa/enable')
      .set('Authorization', `Bearer ${session.accessToken}`)
      .send({ code })
      .expect(200);
    const mfaToken = await mfaTokenOf(session);
    const replay = await request(app.http)
      .post('/v1/auth/mfa/verify')
      .send({ mfaToken, code })
      .expect(401);
    expect(replay.body.code).toBe('MFA_INVALID');
    nextStep();
  });

  it('S4: mfa/enable also locks after 5 wrong codes', async () => {
    const session = await registerTrainer(app.http, 'mfa-enable-lock');
    const setup = await request(app.http)
      .post('/v1/auth/mfa/setup')
      .set('Authorization', `Bearer ${session.accessToken}`)
      .send({ password: session.password })
      .expect(200);
    for (let i = 0; i < 4; i += 1) {
      await request(app.http)
        .post('/v1/auth/mfa/enable')
        .set('Authorization', `Bearer ${session.accessToken}`)
        .send({ code: await wrongCode(setup.body.secret) })
        .expect(401);
    }
    const locked = await request(app.http)
      .post('/v1/auth/mfa/enable')
      .set('Authorization', `Bearer ${session.accessToken}`)
      .send({ code: await wrongCode(setup.body.secret) })
      .expect(429);
    expect(locked.body.code).toBe('ACCOUNT_LOCKED');
    const row = await db.owner.user.findUniqueOrThrow({ where: { id: session.userId } });
    expect(row.mfaEnabled).toBe(false);
  });

  it('S8: forgot password gives the same response and about the same time for a known and an unknown e-mail', async () => {
    const session = await registerTrainer(app.http, 'forgot-timing');
    const timed = async (email: string) => {
      const started = process.hrtime.bigint();
      const response = await request(app.http).post('/v1/auth/password/forgot').send({ email });
      return { response, ms: Number(process.hrtime.bigint() - started) / 1e6 };
    };
    // Warm the routes once, so that the first measure does not include the cold path.
    await timed('warm@test.local');
    const known = await timed(session.email);
    const unknown = await timed(`ghost-${Date.now()}@test.local`);
    expect(known.response.status).toBe(202);
    expect(unknown.response.status).toBe(202);
    expect(known.response.body).toEqual(unknown.response.body);
    expect(known.response.text).toBe(unknown.response.text);
    expect(Object.keys(known.response.headers).sort()).toEqual(
      Object.keys(unknown.response.headers).sort(),
    );
    // Both answers wait for the fixed floor of the route.
    expect(known.ms).toBeGreaterThanOrEqual(400);
    expect(unknown.ms).toBeGreaterThanOrEqual(400);
    expect(Math.abs(known.ms - unknown.ms)).toBeLessThan(150);
    expect(sent.some((message) => message.to === session.email)).toBe(true);
  });
});
