import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { MAIL_PORT } from '../../src/auth/mail.port';
import type { MailMessage } from '../../src/auth/mail.port';
import type { JobsService as JobsServiceType } from '../../src/jobs/jobs.service';
import { createTestApp, createTestDatabase, registerTrainer } from './harness';
import type { TestApp, TestDatabase } from './harness';

const HOUR_MS = 3600 * 1000;
let counter = 0;

function newEmail(prefix: string): string {
  counter += 1;
  return `${prefix}-${Date.now()}-${counter}@test.local`;
}

function signUp(email: string, name = 'Treinadora Nova') {
  return { name, email, password: 'StrongPassword123!', acceptedTermsVersion: '2026-10' };
}

function tokenOf(message: MailMessage | undefined): string {
  if (!message) throw new Error('no e-mail');
  const token = new URL(message.data.url).searchParams.get('token');
  if (!token) throw new Error('the e-mail has no token');
  return token;
}

async function waitFor<T>(
  probe: () => Promise<T | undefined>,
  what: string,
  timeoutMs = 30_000,
): Promise<T> {
  const deadline = Date.now() + timeoutMs;
  for (;;) {
    const value = await probe();
    if (value !== undefined) return value;
    if (Date.now() > deadline) throw new Error(`Timeout: ${what}`);
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
}

/** The real job runner: `auth.mail` in pg-boss, and the daily purge `registrations.purge`. */
describe('auth.mail and registrations.purge (pg-boss)', () => {
  let db: TestDatabase;
  let app: TestApp;
  let jobs: JobsServiceType;
  const sent: MailMessage[] = [];

  beforeAll(async () => {
    db = await createTestDatabase();
    const { installJobsSchema } = await import('../../src/jobs/jobs-schema.js');
    await installJobsSchema(db.ownerUrl);
    app = await createTestApp(db, {
      env: {
        JOBS_ENABLED: 'true',
        JOBS_ROLE: 'api',
        JOBS_POLL_INTERVAL_SECONDS: '0.5',
        JOBS_CRON_ANAMNESIS_EXPIRE: '0 0 1 1 *',
        JOBS_CRON_CLIENTS_ANONYMIZE: '0 0 1 1 *',
        JOBS_CRON_IDEMPOTENCY_PURGE: '0 0 1 1 *',
        JOBS_CRON_REGISTRATIONS_PURGE: '0 0 1 1 *',
      },
      override: (builder) =>
        builder
          .overrideProvider(MAIL_PORT)
          .useValue({ send: async (message: MailMessage) => void sent.push(message) }),
    });
    const { JobsService } = await import('../../src/jobs/jobs.service.js');
    jobs = app.app.get(JobsService);
  });

  afterAll(async () => {
    await app.close();
    await db.drop();
  });

  interface JobRow {
    data: unknown;
    output: unknown;
    state: string;
    singleton_key: string | null;
  }

  async function settledJobs(subjectId: string): Promise<JobRow[]> {
    return waitFor(async () => {
      const rows = await db.owner.$queryRaw<JobRow[]>`
        SELECT data, output, state::text AS state, singleton_key FROM pgboss.job
        WHERE name = 'auth.mail' AND data->>'subjectId' = ${subjectId}`;
      return rows.length > 0 && rows.every((row) => row.state === 'completed') ? rows : undefined;
    }, 'the auth.mail job completes');
  }

  it('creates the auth.mail queues with a dead-letter queue', async () => {
    expect(jobs.state).toBe('running');
    const [queue] = await db.owner.$queryRaw<{ policy: string; dead_letter: string }[]>`
      SELECT policy, dead_letter FROM pgboss.queue WHERE name = 'auth.mail'`;
    expect(queue).toEqual({ policy: 'exclusive', dead_letter: 'auth.mail.dlq' });
  });

  it('REGISTER_CONFIRM: the payload holds ids only, and the e-mailed token confirms the account', async () => {
    const email = newEmail('job-confirm');
    await request(app.http).post('/v1/auth/register').send(signUp(email)).expect(202);
    const pending = await db.owner.pendingRegistration.findUniqueOrThrow({ where: { email } });
    const rows = await settledJobs(pending.id);
    expect(rows).toHaveLength(1);
    expect(rows[0]!.data).toEqual({ kind: 'REGISTER_CONFIRM', subjectId: pending.id });
    expect(rows[0]!.singleton_key).toMatch(
      new RegExp(`^auth\\.mail:REGISTER_CONFIRM:${pending.id}:\\d{8}T\\d{4}$`),
    );
    const message = await waitFor(
      async () => sent.find((m) => m.to === email && m.template === 'register-confirm'),
      'the confirmation e-mail',
    );
    const token = tokenOf(message);
    // No address, no name, and no token in pgboss.job.
    const dump = JSON.stringify(rows);
    expect(dump).not.toContain(email);
    expect(dump).not.toContain(token);
    expect(dump).not.toContain(pending.name);

    // A second sign-up in the same 15-minute window inserts no second job (one e-mail).
    await request(app.http).post('/v1/auth/register').send(signUp(email)).expect(202);
    const [count] = await db.owner.$queryRaw<{ n: number }[]>`
      SELECT count(*)::int AS n FROM pgboss.job WHERE name = 'auth.mail' AND data->>'subjectId' = ${pending.id}`;
    expect(count?.n).toBe(1);

    await request(app.http).post('/v1/auth/register/confirm').send({ token }).expect(200);
  });

  it('PASSWORD_RESET and REGISTER_NOTICE: ids only, and the reset link works', async () => {
    const session = await registerTrainer(app.http, 'job-reset');
    await request(app.http)
      .post('/v1/auth/password/forgot')
      .send({ email: session.email })
      .expect(202);
    await request(app.http).post('/v1/auth/register').send(signUp(session.email)).expect(202);
    const rows = await waitFor(async () => {
      const found = await settledJobs(session.userId);
      return found.length === 2 ? found : undefined;
    }, 'the two jobs of the user complete');
    expect(rows.map((row) => row.data)).toEqual(
      expect.arrayContaining([
        { kind: 'PASSWORD_RESET', subjectId: session.userId },
        { kind: 'REGISTER_NOTICE', subjectId: session.userId },
      ]),
    );
    expect(JSON.stringify(rows)).not.toContain(session.email);
    const reset = await waitFor(
      async () => sent.find((m) => m.to === session.email && m.template === 'password-reset'),
      'the reset e-mail',
    );
    expect(JSON.stringify(rows)).not.toContain(tokenOf(reset));
    await request(app.http)
      .post('/v1/auth/password/reset')
      .send({ token: tokenOf(reset), password: 'AnotherPassword123!' })
      .expect(204);
  });

  it('registrations.purge deletes only the expired rows, and a second run deletes nothing', async () => {
    const expired = await db.owner.pendingRegistration.create({
      data: {
        email: newEmail('purge-old'),
        name: 'Velho',
        passwordHash: 'x',
        acceptedTermsVersion: '2026-10',
        expiresAt: new Date(Date.now() - HOUR_MS),
      },
    });
    const open = await db.owner.pendingRegistration.create({
      data: {
        email: newEmail('purge-open'),
        name: 'Aberto',
        passwordHash: 'x',
        acceptedTermsVersion: '2026-10',
        expiresAt: new Date(Date.now() + HOUR_MS),
      },
    });
    const runChild = async (window: string): Promise<Record<string, unknown>> => {
      await jobs.trigger('registrations.purge', window);
      return waitFor(async () => {
        const [child] = await db.owner.$queryRaw<{ state: string; output: unknown }[]>`
          SELECT state::text AS state, output FROM pgboss.job
          WHERE name = 'registrations.purge.tenant' AND singleton_key = ${`registrations.purge:platform:${window}`}`;
        return child && child.state === 'completed'
          ? (child.output as Record<string, unknown>)
          : undefined;
      }, 'the purge child job completes');
    };
    const first = await runChild('purge-1');
    expect(first).toMatchObject({ tenantId: null, purged: 1 });
    expect(await db.owner.pendingRegistration.findUnique({ where: { id: expired.id } })).toBeNull();
    expect(
      await db.owner.pendingRegistration.findUnique({ where: { id: open.id } }),
    ).not.toBeNull();
    const second = await runChild('purge-2');
    expect(second).toMatchObject({ purged: 0 });
  });
});
