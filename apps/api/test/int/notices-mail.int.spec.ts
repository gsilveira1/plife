import type { NoticeType } from '@personallife/contracts';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { MAIL_PORT } from '../../src/auth/mail.port';
import type { MailMessage, MailPort } from '../../src/auth/mail.port';
import { renderMail } from '../../src/auth/mail-templates';
import { Clock } from '../../src/common/clock';
import { NoticeMailJobs } from '../../src/notices/notice-mail.jobs';
import { NoticeMailQueue } from '../../src/notices/notice-mail.queue';
import type { NoticeSubject } from '../../src/notices/notice-grouping';
import { NoticesService } from '../../src/notices/notices.service';
import type { RaisedNotice } from '../../src/notices/notices.service';
import { PrismaService } from '../../src/tenancy/prisma.service';
import { HOUR_MS } from './auth-mail-helpers';
import { OffsetClock, createTestApp, createTestDatabase, registerTrainer } from './harness';
import type { TestApp, TestDatabase, TrainerSession } from './harness';

const auth = (token: string) => ({ Authorization: `Bearer ${token}` });

/** A mail port that keeps the messages, and can fail the next send (a transient SMTP error). */
class CapturingMail implements MailPort {
  readonly sent: MailMessage[] = [];
  failNext = false;
  async send(message: MailMessage): Promise<void> {
    if (this.failNext) {
      this.failNext = false;
      throw new Error('SMTP connection lost');
    }
    this.sent.push(message);
  }
}

interface JobRow {
  data: Record<string, unknown>;
  singleton_key: string | null;
  delay_seconds: number;
}

/**
 * Notices plan, step 6: the urgent notice e-mail. `raise` queues `notices.mail` in pg-boss (the real
 * runner); the tests call the handler directly with a fake clock, because the job starts 5 minutes later.
 */
describe('notices.mail (urgent notice e-mail)', () => {
  const clock = new OffsetClock();
  const mail = new CapturingMail();
  let db: TestDatabase;
  let app: TestApp;
  let notices: NoticesService;
  let prisma: PrismaService;
  let jobs: NoticeMailJobs;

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
        builder.overrideProvider(Clock).useValue(clock).overrideProvider(MAIL_PORT).useValue(mail),
    });
    notices = app.app.get(NoticesService);
    prisma = app.app.get(PrismaService);
    jobs = app.app.get(NoticeMailJobs);
  });

  afterAll(async () => {
    await app.close();
    await db.drop();
  });

  beforeEach(() => {
    clock.offsetMs = 0;
  });

  const raise = (tenantId: string, type: NoticeType, subject: NoticeSubject) =>
    prisma
      .forTenant(tenantId)
      .$transaction((tx): Promise<RaisedNotice[]> => notices.raise(tx, tenantId, type, subject))
      .then(async (raised) => {
        await notices.afterCommit(raised);
        return raised;
      });

  const resolve = (tenantId: string, type: NoticeType, subjectKey: string) =>
    prisma
      .forTenant(tenantId)
      .$transaction((tx) => notices.resolve(tx, tenantId, type, subjectKey));

  async function jobsOf(tenantId: string): Promise<JobRow[]> {
    return db.owner.$queryRaw<JobRow[]>`
      SELECT data, singleton_key,
             extract(epoch FROM (start_after - created_on))::float AS delay_seconds
      FROM pgboss.job WHERE name = 'notices.mail' AND data->>'tenantId' = ${tenantId}
      ORDER BY created_on`;
  }

  /** Raises a notice and runs the handler of its job, as the runner does after 5 minutes. */
  async function raiseAndRun(owner: TrainerSession, type: NoticeType, subjectKey: string) {
    const [raised] = await raise(owner.tenantId, type, { subjectKey });
    const rows = await jobsOf(owner.tenantId);
    const row = rows.find((r) => r.data['noticeId'] === raised!.noticeId);
    if (!row) throw new Error('no notices.mail job for the notice');
    return { raised: raised!, outcome: await jobs.handle(row.data) };
  }

  // The auth e-mails of the sign-up also go through the port: keep only the notice e-mails.
  const mailsTo = (email: string) =>
    mail.sent.filter((m) => m.to === email && m.template.startsWith('notice-'));

  it('creates the notices.mail queues with their own limits', async () => {
    const [queue] = await db.owner.$queryRaw<Record<string, unknown>[]>`
      SELECT policy, dead_letter, retry_limit, retry_delay, retry_backoff, expire_seconds
      FROM pgboss.queue WHERE name = 'notices.mail'`;
    expect(queue).toEqual({
      policy: 'exclusive',
      dead_letter: 'notices.mail.dlq',
      retry_limit: 5,
      retry_delay: 60,
      retry_backoff: true,
      expire_seconds: 300,
    });
  });

  it('a new QUOTA_100 notice queues one job (ids only, start after 5 minutes) that sends the e-mail', async () => {
    const owner = await registerTrainer(app.http, 'mail-send');
    const [raised] = await raise(owner.tenantId, 'QUOTA_100', { subjectKey: 'band:100:2026-12' });
    const rows = await jobsOf(owner.tenantId);
    expect(rows).toHaveLength(1);
    expect(rows[0]!.data).toEqual({
      tenantId: owner.tenantId,
      noticeId: raised!.noticeId,
      userId: owner.userId,
      type: 'QUOTA_100',
    });
    expect(rows[0]!.singleton_key).toBe(`notices.mail:${raised!.noticeId}`);
    expect(rows[0]!.delay_seconds).toBeGreaterThanOrEqual(299);
    expect(rows[0]!.delay_seconds).toBeLessThanOrEqual(301);
    expect(JSON.stringify(rows)).not.toContain(owner.email);

    const outcome = await jobs.handle(rows[0]!.data);
    expect(outcome).toEqual({ noticeId: raised!.noticeId, type: 'QUOTA_100', sent: true });
    const sent = mailsTo(owner.email);
    expect(sent).toHaveLength(1);
    expect(sent[0]).toMatchObject({
      template: 'notice-quota-100',
      data: {
        url: 'http://localhost:4321/app/account/plans',
        accountUrl: 'http://localhost:4321/app/account',
      },
    });
    const logs = await db.owner.noticeMailLog.findMany({ where: { userId: owner.userId } });
    expect(logs).toEqual([
      expect.objectContaining({ tenantId: owner.tenantId, type: 'QUOTA_100' }),
    ]);
  });

  it('a new occurrence of an open notice queues nothing', async () => {
    const owner = await registerTrainer(app.http, 'mail-occurrence');
    await raise(owner.tenantId, 'OWN_NUMBER_DOWN', { subjectKey: 'sender:a' });
    const [again] = await raise(owner.tenantId, 'OWN_NUMBER_DOWN', { subjectKey: 'sender:a' });
    expect(again!.created).toBe(false);
    expect(await jobsOf(owner.tenantId)).toHaveLength(1);
  });

  it.each(['QUOTA_80', 'MEDICAL_CLEARANCE'] as const)('%s queues nothing', async (type) => {
    const owner = await registerTrainer(app.http, 'mail-other-type');
    const [raised] = await raise(owner.tenantId, type, { subjectKey: `key:${type}` });
    expect(raised!.created).toBe(true);
    expect(await jobsOf(owner.tenantId)).toEqual([]);
  });

  it('sends nothing when the notice is read before the job runs', async () => {
    const owner = await registerTrainer(app.http, 'mail-read');
    const [raised] = await raise(owner.tenantId, 'QUOTA_100', { subjectKey: 'band:100:2026-12' });
    await request(app.http)
      .post(`/v1/notices/${raised!.noticeId}/read`)
      .set(auth(owner.accessToken))
      .expect(204);
    const [row] = await jobsOf(owner.tenantId);
    expect(await jobs.handle(row!.data)).toMatchObject({ sent: false, reason: 'read' });
    expect(mailsTo(owner.email)).toEqual([]);
  });

  it('sends nothing when the notice is resolved before the job runs', async () => {
    const owner = await registerTrainer(app.http, 'mail-resolved');
    await raise(owner.tenantId, 'OWN_NUMBER_DOWN', { subjectKey: 'sender:b' });
    await resolve(owner.tenantId, 'OWN_NUMBER_DOWN', 'sender:b');
    const [row] = await jobsOf(owner.tenantId);
    expect(await jobs.handle(row!.data)).toMatchObject({ sent: false, reason: 'resolved' });
    expect(mailsTo(owner.email)).toEqual([]);
  });

  it('the switch of the account page persists, and the job sends nothing when it is off', async () => {
    const owner = await registerTrainer(app.http, 'mail-switch');
    const me = await request(app.http).get('/v1/users/me').set(auth(owner.accessToken)).expect(200);
    expect(me.body.urgentNoticeEmail).toBe(true);
    const off = await request(app.http)
      .put('/v1/users/me')
      .set(auth(owner.accessToken))
      .send({ name: me.body.name, urgentNoticeEmail: false })
      .expect(200);
    expect(off.body.urgentNoticeEmail).toBe(false);
    // A name change without the field keeps the switch.
    await request(app.http)
      .put('/v1/users/me')
      .set(auth(owner.accessToken))
      .send({ name: 'Outro Nome' })
      .expect(200);
    const after = await request(app.http)
      .get('/v1/users/me')
      .set(auth(owner.accessToken))
      .expect(200);
    expect(after.body).toMatchObject({ name: 'Outro Nome', urgentNoticeEmail: false });
    await request(app.http)
      .put('/v1/users/me')
      .set(auth(owner.accessToken))
      .send({ name: 'Outro Nome', urgentNoticeEmail: 'no' })
      .expect(400);

    const { outcome } = await raiseAndRun(owner, 'QUOTA_100', 'band:100:2026-12');
    expect(outcome).toMatchObject({ sent: false, reason: 'switched_off' });
    expect(mailsTo(owner.email)).toEqual([]);
  });

  it('a second notice of the same type in 24 hours makes no e-mail; a new row after resolve sends after 24 hours', async () => {
    const owner = await registerTrainer(app.http, 'mail-window');
    const first = await raiseAndRun(owner, 'OWN_NUMBER_DOWN', 'sender:c');
    expect(first.outcome).toMatchObject({ sent: true });

    // A second number goes down 1 hour later: a new notice, but no second e-mail.
    clock.offsetMs = HOUR_MS;
    const second = await raiseAndRun(owner, 'OWN_NUMBER_DOWN', 'sender:d');
    expect(second.outcome).toMatchObject({ sent: false, reason: 'recent' });

    // The first number comes back and goes down again 25 hours later: a new row, a new e-mail.
    await resolve(owner.tenantId, 'OWN_NUMBER_DOWN', 'sender:c');
    clock.offsetMs = 25 * HOUR_MS;
    const third = await raiseAndRun(owner, 'OWN_NUMBER_DOWN', 'sender:c');
    expect(third.raised.created).toBe(true);
    expect(third.outcome).toMatchObject({ sent: true });
    expect(mailsTo(owner.email)).toHaveLength(2);
    expect(mailsTo(owner.email).map((m) => m.template)).toEqual([
      'notice-own-number-down',
      'notice-own-number-down',
    ]);
  });

  it('the 24-hour rule is for each type: a QUOTA_100 e-mail does not stop an OWN_NUMBER_DOWN e-mail', async () => {
    const owner = await registerTrainer(app.http, 'mail-types');
    expect((await raiseAndRun(owner, 'QUOTA_100', 'band:100:2026-12')).outcome.sent).toBe(true);
    expect((await raiseAndRun(owner, 'OWN_NUMBER_DOWN', 'sender:e')).outcome.sent).toBe(true);
  });

  it('atomic claim: two parallel jobs of the same user and type send one e-mail', async () => {
    const owner = await registerTrainer(app.http, 'mail-parallel');
    await raise(owner.tenantId, 'OWN_NUMBER_DOWN', { subjectKey: 'sender:f' });
    await raise(owner.tenantId, 'OWN_NUMBER_DOWN', { subjectKey: 'sender:g' });
    const rows = await jobsOf(owner.tenantId);
    expect(rows).toHaveLength(2);
    const outcomes = await Promise.all(rows.map((row) => jobs.handle(row.data)));
    expect(outcomes.filter((o) => o.sent)).toHaveLength(1);
    expect(mailsTo(owner.email)).toHaveLength(1);
    expect(await db.owner.noticeMailLog.count({ where: { userId: owner.userId } })).toBe(1);
  });

  it('idempotent: a retry after a sent e-mail sends nothing; a retry after a failed send sends it', async () => {
    const owner = await registerTrainer(app.http, 'mail-retry');
    await raise(owner.tenantId, 'QUOTA_100', { subjectKey: 'band:100:2026-12' });
    const [row] = await jobsOf(owner.tenantId);

    mail.failNext = true;
    await expect(jobs.handle(row!.data)).rejects.toThrow(/SMTP/);
    expect(await db.owner.noticeMailLog.count({ where: { userId: owner.userId } })).toBe(0);

    expect(await jobs.handle(row!.data)).toMatchObject({ sent: true });
    expect(await jobs.handle(row!.data)).toMatchObject({ sent: false, reason: 'recent' });
    expect(mailsTo(owner.email)).toHaveLength(1);
  });

  it('AV-A2: a slow queue does not hold the transaction of the caller; the e-mail job is sent after the commit', async () => {
    const owner = await registerTrainer(app.http, 'mail-slow-queue');
    const queue = app.app.get(NoticeMailQueue);
    const original = queue.enqueue.bind(queue);
    // Longer than the 5-second time-out of an interactive Prisma transaction.
    const spy = vi.spyOn(queue, 'enqueue').mockImplementation(async (data) => {
      await new Promise((done) => setTimeout(done, 6000));
      return original(data);
    });
    try {
      const db = prisma.forTenant(owner.tenantId);
      const raised = await db.$transaction((tx) =>
        notices.raise(tx, owner.tenantId, 'OWN_NUMBER_DOWN', { subjectKey: 'sender:slow' }),
      );
      // The domain change committed, and no job was sent while the transaction was open.
      expect(spy).not.toHaveBeenCalled();
      expect(await db.notice.count({ where: { id: raised[0]!.noticeId } })).toBe(1);

      await notices.afterCommit(raised);
      expect(spy).toHaveBeenCalledTimes(1);
      const rows = await jobsOf(owner.tenantId);
      expect(rows.map((row) => row.data['noticeId'])).toEqual([raised[0]!.noticeId]);
    } finally {
      spy.mockRestore();
    }
  }, 30_000);

  it('AV-A2: a rollback after raise sends no job', async () => {
    const owner = await registerTrainer(app.http, 'mail-rollback');
    await expect(
      prisma.forTenant(owner.tenantId).$transaction(async (tx) => {
        await notices.raise(tx, owner.tenantId, 'QUOTA_100', { subjectKey: 'band:100:2026-12' });
        throw new Error('domain change failed (test)');
      }),
    ).rejects.toThrow(/domain change failed/);
    expect(await jobsOf(owner.tenantId)).toEqual([]);
    expect(await db.owner.notice.count({ where: { tenantId: owner.tenantId } })).toBe(0);
  });

  it('the job sends nothing for a notice that does not exist', async () => {
    const owner = await registerTrainer(app.http, 'mail-missing');
    await expect(
      jobs.handle({
        tenantId: owner.tenantId,
        noticeId: '6f1c2e3a-5b7d-4c8e-9f0a-1b2c3d4e5f99',
        userId: owner.userId,
        type: 'QUOTA_100',
      }),
    ).resolves.toMatchObject({ sent: false });
    expect(mailsTo(owner.email)).toEqual([]);
  });

  it('refuses a payload that is not valid (dead letter, no retry)', async () => {
    await expect(jobs.handle({ noticeId: 'x' })).rejects.toThrow(/not valid/);
  });

  it('the rendered e-mail has the tenant name and no client name, e-mail, or phone', async () => {
    const owner = await registerTrainer(app.http, 'mail-privacy');
    await db.owner.tenant.update({
      where: { id: owner.tenantId },
      data: { name: 'Studio Privado' },
    });
    const client = await db.owner.client.create({
      data: {
        tenantId: owner.tenantId,
        trainerId: owner.userId,
        name: 'Cliente Sigilosa',
        phone: '+5551998764321',
        modality: 'PRESENCIAL',
      },
    });
    await raise(owner.tenantId, 'OWN_NUMBER_DOWN', {
      subjectKey: `sender:h`,
      clientId: client.id,
    });
    const [row] = await jobsOf(owner.tenantId);
    expect(await jobs.handle(row!.data)).toMatchObject({ sent: true });
    const [message] = mailsTo(owner.email);
    const rendered = renderMail(message!.template, message!.data);
    const all = `${rendered.subject}\n${rendered.html}\n${rendered.text}\n${JSON.stringify(message!.data)}`;
    expect(all).toContain('Studio Privado');
    expect(all).not.toContain('Cliente Sigilosa');
    expect(all).not.toContain('998764321');
    expect(all).not.toContain(client.id);
    expect(all).not.toContain(owner.email);
  });

  it('deleting the user deletes the log rows (cascade)', async () => {
    const owner = await registerTrainer(app.http, 'mail-cascade');
    await raiseAndRun(owner, 'QUOTA_100', 'band:100:2026-12');
    expect(await db.owner.noticeMailLog.count({ where: { userId: owner.userId } })).toBe(1);
    await db.owner.membership.deleteMany({ where: { userId: owner.userId } });
    await db.owner.notice.deleteMany({ where: { userId: owner.userId } });
    await db.owner.refreshToken.deleteMany({ where: { userId: owner.userId } });
    await db.owner.$executeRaw`DELETE FROM "users" WHERE id = ${owner.userId}::uuid`;
    expect(await db.owner.noticeMailLog.count({ where: { userId: owner.userId } })).toBe(0);
  });
});
