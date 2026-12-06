import { randomUUID } from 'node:crypto';
import {
  ADMIN_JOB_PAYLOAD_MAX_BYTES,
  AdminJobDetail,
  AdminJobsOverview,
} from '@personallife/contracts';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, inject, it } from 'vitest';
import { Clock } from '../../src/common/clock';
import type { PgBoss } from '../../src/jobs/boss';
import { OffsetClock, createTestApp, createTestDatabase, registerTrainer } from './harness';
import type { TestApp, TestDatabase } from './harness';
import { loginPlatform } from './platform-session';
import type { PlatformSession } from './platform-session';

/**
 * Patch 2 (section 16.3, RN48): the pg-boss panel of the admin console, with a real pg-boss 12 in the
 * test database. The API runs with `JOBS_ROLE=api`, so no worker takes the jobs of the media queues and
 * of `auth.mail`: the fixtures in those queues keep their states.
 */

const NEVER = '0 0 1 1 *';
const QUEUE = 'media.purge-raw.tenant';
const REASON = 'Ticket 101: check the panel action';

interface Fixture {
  id: string;
  name: string;
  state: 'created' | 'retry' | 'active' | 'completed' | 'cancelled' | 'failed';
  data: unknown;
  output?: unknown;
  createdOn: Date;
  completedOn?: Date;
}

describe('admin jobs panel (section 16.3, RN48)', () => {
  const clock = new OffsetClock();
  const base = Date.now() - 10 * 60_000;
  const at = (minutes: number) => new Date(base + minutes * 60_000);
  const tenantA = randomUUID();
  const tenantB = randomUUID();
  const ids = {
    failed: randomUUID(),
    created: randomUUID(),
    completed: randomUUID(),
    cancelled: randomUUID(),
    active: randomUUID(),
    mail: randomUUID(),
    big: randomUUID(),
  };
  let db: TestDatabase;
  let app: TestApp;
  let probe: PgBoss;
  let admin: PlatformSession;
  let supportToken: string;
  let trainerToken: string;

  const asAdmin = () => ({ Authorization: `Bearer ${admin.accessToken}` });

  async function insertJobs(rows: Fixture[]): Promise<void> {
    for (const row of rows) {
      await db.ownerPool.query(
        `INSERT INTO pgboss.job
           (id, name, data, output, state, retry_limit, created_on, start_after, started_on, completed_on)
         VALUES ($1, $2, $3, $4, $5::pgboss.job_state, 2, $6, $7, $8, $9)`,
        [
          row.id,
          row.name,
          JSON.stringify(row.data),
          row.output === undefined ? null : JSON.stringify(row.output),
          row.state,
          row.createdOn,
          // A created job starts in the future, so that no maintenance or worker touches it.
          row.state === 'created' ? new Date(Date.now() + 86_400_000) : row.createdOn,
          ['active', 'completed', 'failed'].includes(row.state) ? row.createdOn : null,
          row.completedOn ?? null,
        ],
      );
    }
  }

  async function auditRows(action: string) {
    return db.owner.auditLog.findMany({ where: { action }, orderBy: { createdAt: 'asc' } });
  }

  beforeAll(async () => {
    db = await createTestDatabase();
    const { installJobsSchema } = await import('../../src/jobs/jobs-schema.js');
    await installJobsSchema(db.ownerUrl);

    // The queues of the fixtures. In production the media worker and the auth e-mail worker create them.
    const { createBoss, ensureQueues } = await import('../../src/jobs/boss.js');
    const { MEDIA_JOB_TYPES, AUTH_MAIL_QUEUES } = await import('../../src/jobs/job-definitions.js');
    probe = createBoss({
      connectionString: db.appUrl,
      applicationName: 'admin-jobs-int-probe',
      migrate: false,
      worker: false,
      max: 1,
    });
    await probe.start();
    for (const type of MEDIA_JOB_TYPES) {
      await ensureQueues(probe, type, { retryLimit: 2, retryDelaySeconds: 30 });
    }
    await probe.createQueue(AUTH_MAIL_QUEUES.deadLetter);
    await probe.createQueue(AUTH_MAIL_QUEUES.queue, { deadLetter: AUTH_MAIL_QUEUES.deadLetter });

    app = await createTestApp(db, {
      env: {
        JOBS_ENABLED: 'true',
        JOBS_ROLE: 'api',
        JOBS_POLL_INTERVAL_SECONDS: '0.5',
        JOBS_CRON_ANAMNESIS_EXPIRE: NEVER,
        JOBS_CRON_CLIENTS_ANONYMIZE: NEVER,
        JOBS_CRON_IDEMPOTENCY_PURGE: NEVER,
        JOBS_CRON_REGISTRATIONS_PURGE: NEVER,
        JOBS_CRON_NOTICES_PURGE: NEVER,
      },
      override: (builder) => builder.overrideProvider(Clock).useValue(clock),
    });
    const ctx = inject('pgTest');
    admin = await loginPlatform(app.http, clock, ctx.adminEmail, ctx.adminPassword);

    const trainer = await registerTrainer(app.http, 'admin-jobs');
    trainerToken = trainer.accessToken;
    const { TokenService } = await import('../../src/auth/token.service.js');
    const supportRole = await db.owner.role.findFirstOrThrow({
      where: { tenantId: null, key: 'PLATFORM_SUPPORT' },
    });
    supportToken = (
      await app.app.get(TokenService).signAccessToken({
        sub: admin.userId,
        tenantId: null,
        roleIds: [supportRole.id],
      })
    ).token;

    await insertJobs([
      {
        id: ids.failed,
        name: QUEUE,
        state: 'failed',
        data: { tenantId: tenantA, window: 'w1', secret: 'S3CR3T' },
        output: { message: 'boom', nested: { authorization: 'Bearer abc' } },
        createdOn: at(1),
        completedOn: at(2),
      },
      {
        id: ids.created,
        name: QUEUE,
        state: 'created',
        data: { tenantId: tenantB, window: 'w2' },
        createdOn: at(2),
      },
      {
        id: ids.completed,
        name: QUEUE,
        state: 'completed',
        data: { tenantId: tenantA, window: 'w3' },
        output: { purged: 3 },
        createdOn: at(3),
        completedOn: at(4),
      },
      {
        id: ids.cancelled,
        name: QUEUE,
        state: 'cancelled',
        data: { tenantId: tenantA, window: 'w4' },
        createdOn: at(4),
        completedOn: at(5),
      },
      {
        id: ids.active,
        name: QUEUE,
        state: 'active',
        data: { tenantId: tenantB, window: 'w5' },
        createdOn: at(5),
      },
      {
        id: ids.mail,
        name: 'auth.mail',
        state: 'created',
        data: { kind: 'PASSWORD_RESET', subjectId: randomUUID(), email: 'person@test.local' },
        createdOn: at(6),
      },
      {
        id: ids.big,
        name: 'auth.mail.dlq',
        state: 'created',
        data: { filler: 'x'.repeat(ADMIN_JOB_PAYLOAD_MAX_BYTES * 2), token: 'T0K3N' },
        createdOn: at(7),
      },
    ]);
  });

  afterAll(async () => {
    await probe?.stop({ graceful: false });
    await app?.close();
    await db?.drop();
  });

  it('gives the overview of every queue with the counts, the cron, the last end times, and the runner state', async () => {
    const response = await request(app.http)
      .get('/v1/admin/jobs/overview')
      .set(asAdmin())
      .expect(200);
    const overview = AdminJobsOverview.parse(response.body);
    expect(overview.runnerState).toBe('running');
    const byName = new Map(overview.queues.map((queue) => [queue.name, queue]));
    expect(byName.get(QUEUE)).toMatchObject({
      kind: 'TENANT',
      jobType: 'media.purge-raw',
      cron: null,
      counts: { created: 1, retry: 0, active: 1, completed: 1, cancelled: 1, failed: 1 },
      lastCompletedAt: at(4).toISOString(),
      lastFailedAt: at(2).toISOString(),
    });
    expect(byName.get('anamnesis.expire')).toMatchObject({ kind: 'PRIMARY', cron: NEVER });
    expect(byName.get('media.purge-raw.dlq')?.kind).toBe('DEAD_LETTER');
    expect(byName.get('auth.mail')).toMatchObject({ kind: 'EVENT', counts: { created: 1 } });
    expect(byName.get('media.process')?.kind).toBe('EVENT');
    expect((await auditRows('admin.jobs.read')).length).toBeGreaterThanOrEqual(1);
  });

  it('lists the jobs newest first with the filters and a keyset cursor', async () => {
    const list = (query: Record<string, string | number>) =>
      request(app.http).get('/v1/admin/jobs').query(query).set(asAdmin());

    const all = await list({ queue: QUEUE }).expect(200);
    expect(all.body.items.map((job: { id: string }) => job.id)).toEqual([
      ids.active,
      ids.cancelled,
      ids.completed,
      ids.created,
      ids.failed,
    ]);
    expect(all.body.items[0]).toMatchObject({ queue: QUEUE, state: 'active', tenantId: tenantB });

    const failed = await list({ state: 'failed' }).expect(200);
    expect(failed.body.items.map((job: { id: string }) => job.id)).toEqual([ids.failed]);

    const ofTenant = await list({ tenantId: tenantA }).expect(200);
    expect(ofTenant.body.items.map((job: { id: string }) => job.id)).toEqual([
      ids.cancelled,
      ids.completed,
      ids.failed,
    ]);

    const window = await list({
      queue: QUEUE,
      from: at(2).toISOString(),
      to: at(4).toISOString(),
    }).expect(200);
    expect(window.body.items.map((job: { id: string }) => job.id)).toEqual([
      ids.cancelled,
      ids.completed,
      ids.created,
    ]);

    // Pages of two rows: the cursor continues after the last row, with no gap and no repeat.
    const seen: string[] = [];
    let cursor: string | null = null;
    do {
      const query: Record<string, string | number> = { queue: QUEUE, limit: 2 };
      if (cursor) query['cursor'] = cursor;
      const page: request.Response = await list(query).expect(200);
      seen.push(...page.body.items.map((job: { id: string }) => job.id));
      cursor = page.body.nextCursor as string | null;
    } while (cursor);
    expect(seen).toEqual(all.body.items.map((job: { id: string }) => job.id));

    // Across all the queues of the API.
    const every = await list({ limit: 100 }).expect(200);
    expect(every.body.items.length).toBeGreaterThanOrEqual(7);

    await list({ cursor: 'bm90LWEtY3Vyc29y' }).expect(400);
    await list({ queue: 'other.queue' }).expect(404);
    await list({ state: 'unknown' }).expect(400);
    // A filter value is a bind parameter, never SQL text. The test setup also sends other jobs (for
    // example `auth.mail` of the trainer sign-up), so compare the count before and after the request.
    const jobCount = async () =>
      (await db.ownerPool.query('SELECT count(*)::int AS n FROM pgboss.job')).rows[0].n as number;
    const before = await jobCount();
    const injection = await list({ queue: "a'; DROP TABLE pgboss.job; --" });
    expect(injection.status).toBe(400);
    expect(await jobCount()).toBe(before);
  });

  it('finding P2-A4: without dates, the list shows the jobs of the last 7 days only', async () => {
    const oldId = randomUUID();
    const queue = 'media.purge-deleted.tenant';
    await insertJobs([
      {
        id: oldId,
        name: queue,
        state: 'completed',
        data: { tenantId: randomUUID(), window: 'old' },
        createdOn: new Date(Date.now() - 8 * 86_400_000),
        completedOn: new Date(Date.now() - 8 * 86_400_000),
      },
    ]);
    const ids = async (query: Record<string, string>) =>
      (
        await request(app.http).get('/v1/admin/jobs').query(query).set(asAdmin()).expect(200)
      ).body.items.map((job: { id: string }) => job.id) as string[];
    expect(await ids({ queue })).not.toContain(oldId);
    // An explicit range shows the old job. A `to` date alone gives the 7 days before it.
    const from = new Date(Date.now() - 9 * 86_400_000).toISOString();
    expect(await ids({ queue, from })).toContain(oldId);
    const to = new Date(Date.now() - 7 * 86_400_000).toISOString();
    expect(await ids({ queue, to })).toEqual([oldId]);
  });

  it('finding P2-A4: the list reads the time index of the job table in order, with no sort', async () => {
    const session = await db.ownerPool.connect();
    try {
      // The test table is small, so the planner selects a scan and a sort by default. Without these plans
      // it uses an index that gives the order, when one exists.
      await session.query(
        'SET enable_seqscan = off; SET enable_bitmapscan = off; SET enable_sort = off',
      );
      const plan = await session.query<{ 'QUERY PLAN': string }>(
        `EXPLAIN SELECT id FROM pgboss.job
         WHERE name IN ('auth.mail', 'media.process') AND created_on >= $1::timestamptz
         ORDER BY created_on DESC, id DESC LIMIT 21`,
        [new Date(Date.now() - 7 * 86_400_000)],
      );
      const text = plan.rows.map((row) => row['QUERY PLAN']).join('\n');
      expect(text).toMatch(/Index Scan using job_common_created_on_id_idx/);
      expect(text).not.toMatch(/Sort/);
    } finally {
      session.release();
    }
  });

  it('gives the detail with the redaction at all depths and the size limit', async () => {
    const failed = await request(app.http)
      .get(`/v1/admin/jobs/${QUEUE}/${ids.failed}`)
      .set(asAdmin())
      .expect(200);
    const detail = AdminJobDetail.parse(failed.body);
    expect(detail).toMatchObject({
      id: ids.failed,
      state: 'failed',
      tenantId: tenantA,
      data: { tenantId: tenantA, window: 'w1', secret: '[REDACTED]' },
      output: { message: 'boom', nested: { authorization: '[REDACTED]' } },
      redacted: true,
      truncated: false,
    });
    expect(JSON.stringify(failed.body)).not.toContain('S3CR3T');

    const mail = await request(app.http)
      .get(`/v1/admin/jobs/auth.mail/${ids.mail}`)
      .set(asAdmin())
      .expect(200);
    expect(mail.body.data.email).toBe('[REDACTED]');
    expect(mail.body.output).toBeNull();

    const big = await request(app.http)
      .get(`/v1/admin/jobs/auth.mail.dlq/${ids.big}`)
      .set(asAdmin())
      .expect(200);
    expect(big.body).toMatchObject({ redacted: true, truncated: true });
    expect(typeof big.body.data).toBe('string');
    expect(Buffer.byteLength(big.body.data as string)).toBeLessThanOrEqual(
      ADMIN_JOB_PAYLOAD_MAX_BYTES,
    );
    expect(JSON.stringify(big.body)).not.toContain('T0K3N');

    const reads = await auditRows('admin.job.read');
    expect(reads.map((row) => row.targetId)).toEqual(
      expect.arrayContaining([ids.failed, ids.mail, ids.big]),
    );

    await request(app.http)
      .get(`/v1/admin/jobs/${QUEUE}/${randomUUID()}`)
      .set(asAdmin())
      .expect(404);
    await request(app.http).get(`/v1/admin/jobs/${QUEUE}/not-a-uuid`).set(asAdmin()).expect(400);
    await request(app.http)
      .get(`/v1/admin/jobs/Bad%20Queue/${ids.failed}`)
      .set(asAdmin())
      .expect(400);
    // The job exists, but in another queue.
    await request(app.http)
      .get(`/v1/admin/jobs/auth.mail/${ids.failed}`)
      .set(asAdmin())
      .expect(404);
  });

  it('retries only a failed job, with the reason in the audit row', async () => {
    const response = await request(app.http)
      .post(`/v1/admin/jobs/${QUEUE}/${ids.failed}/retry`)
      .set(asAdmin())
      .send({ reason: REASON })
      .expect(200);
    expect(response.body.job).toMatchObject({ id: ids.failed, state: 'retry' });
    const [row] = await auditRows('admin.jobs.retry');
    expect(row).toMatchObject({
      id: response.body.auditId,
      tenantId: null,
      actorType: 'USER',
      actorId: admin.userId,
      targetId: ids.failed,
      reason: `${QUEUE} (failed): ${REASON}`,
    });

    for (const id of [ids.failed, ids.cancelled, ids.completed, ids.active]) {
      const refused = await request(app.http)
        .post(`/v1/admin/jobs/${QUEUE}/${id}/retry`)
        .set(asAdmin())
        .send({ reason: REASON })
        .expect(409);
      expect(refused.body.code).toBe('JOB_STATE_CONFLICT');
    }
    // A refused action writes no audit row.
    expect(await auditRows('admin.jobs.retry')).toHaveLength(1);

    await request(app.http)
      .post(`/v1/admin/jobs/${QUEUE}/${randomUUID()}/retry`)
      .set(asAdmin())
      .send({ reason: REASON })
      .expect(404);
    await request(app.http)
      .post(`/v1/admin/jobs/other.queue/${ids.failed}/retry`)
      .set(asAdmin())
      .send({ reason: REASON })
      .expect(404);
    const short = await request(app.http)
      .post(`/v1/admin/jobs/${QUEUE}/${ids.failed}/retry`)
      .set(asAdmin())
      .send({ reason: 'short' })
      .expect(400);
    expect(short.body.code).toBe('VALIDATION_FAILED');
  });

  it('cancels only a created or retry job', async () => {
    for (const id of [ids.created, ids.failed]) {
      const response = await request(app.http)
        .post(`/v1/admin/jobs/${QUEUE}/${id}/cancel`)
        .set(asAdmin())
        .send({ reason: REASON })
        .expect(200);
      expect(response.body.job).toMatchObject({ id, state: 'cancelled' });
      expect(response.body.auditId).toEqual(expect.any(String));
    }
    const rows = await auditRows('admin.jobs.cancel');
    expect(rows.map((row) => row.targetId).sort()).toEqual([ids.created, ids.failed].sort());
    // `failed` was in `retry` after the retry test.
    expect(rows.find((row) => row.targetId === ids.failed)?.reason).toBe(
      `${QUEUE} (retry): ${REASON}`,
    );

    for (const id of [ids.completed, ids.cancelled]) {
      const refused = await request(app.http)
        .post(`/v1/admin/jobs/${QUEUE}/${id}/cancel`)
        .set(asAdmin())
        .send({ reason: REASON })
        .expect(409);
      expect(refused.body.code).toBe('JOB_STATE_CONFLICT');
    }
    expect(await auditRows('admin.jobs.cancel')).toHaveLength(2);
  });

  it('refuses to cancel an active job, because its handler does not stop (an e-mail still goes out)', async () => {
    const refused = await request(app.http)
      .post(`/v1/admin/jobs/${QUEUE}/${ids.active}/cancel`)
      .set(asAdmin())
      .send({ reason: REASON })
      .expect(409);
    expect(refused.body.code).toBe('JOB_STATE_CONFLICT');
    expect(refused.body.detail).toMatch(/active/);
    const row = await probe.getJobById(QUEUE, ids.active);
    expect(row?.state).toBe('active');
    expect(
      (await auditRows('admin.jobs.cancel')).some((audit) => audit.targetId === ids.active),
    ).toBe(false);
  });

  it('answers 409 when a retry meets a live job with the same singleton key (policy exclusive)', async () => {
    // A failed `media.process` job of one item, and the job that the pending sweep sent for the same item.
    const key = `media.process:${randomUUID()}`;
    const failedId = randomUUID();
    const liveId = randomUUID();
    for (const [id, state] of [
      [failedId, 'failed'],
      [liveId, 'created'],
    ] as const) {
      await db.ownerPool.query(
        `INSERT INTO pgboss.job (id, name, data, state, policy, singleton_key, retry_limit, start_after,
           completed_on)
         VALUES ($1, 'media.process', $2, $3::pgboss.job_state, 'exclusive', $4, 2, $5, $6)`,
        [
          id,
          JSON.stringify({ mediaId: key.slice('media.process:'.length) }),
          state,
          key,
          new Date(Date.now() + 86_400_000),
          state === 'failed' ? new Date() : null,
        ],
      );
    }
    const before = (await auditRows('admin.jobs.retry')).length;
    const refused = await request(app.http)
      .post(`/v1/admin/jobs/media.process/${failedId}/retry`)
      .set(asAdmin())
      .send({ reason: REASON })
      .expect(409);
    expect(refused.body.code).toBe('JOB_STATE_CONFLICT');
    expect((await probe.getJobById('media.process', failedId))?.state).toBe('failed');
    expect(await auditRows('admin.jobs.retry')).toHaveLength(before);
  });

  it('runs a primary job now, with the optional window, and audits each run', async () => {
    const first = await request(app.http)
      .post('/v1/admin/jobs/run')
      .set(asAdmin())
      .send({ jobType: 'media.purge-raw', reason: REASON })
      .expect(202);
    expect(first.body).toMatchObject({ jobId: expect.any(String), queue: 'media.purge-raw' });
    const sent = await probe.getJobById<object>('media.purge-raw', first.body.jobId as string);
    expect(sent).toMatchObject({ state: 'created', data: {} });

    // Policy `exclusive`: one primary job queued at a time, so pg-boss inserts nothing.
    const second = await request(app.http)
      .post('/v1/admin/jobs/run')
      .set(asAdmin())
      .send({ jobType: 'media.purge-raw', window: 'manual-1', reason: REASON })
      .expect(202);
    expect(second.body.jobId).toBeNull();

    const withWindow = await request(app.http)
      .post('/v1/admin/jobs/run')
      .set(asAdmin())
      .send({ jobType: 'media.purge-deleted', window: 'manual-2', reason: REASON })
      .expect(202);
    const windowJob = await probe.getJobById<object>(
      'media.purge-deleted',
      withWindow.body.jobId as string,
    );
    expect(windowJob?.data).toEqual({ window: 'manual-2' });

    const rows = await auditRows('admin.jobs.run');
    expect(rows).toHaveLength(3);
    expect(rows[0]).toMatchObject({
      id: first.body.auditId,
      targetId: first.body.jobId,
      actorId: admin.userId,
      reason: `media.purge-raw (window: current): ${REASON}`,
    });
    expect(rows[2]?.reason).toBe(`media.purge-deleted (window: manual-2): ${REASON}`);

    // `auth.mail` is an event job, not a scheduled type.
    await request(app.http)
      .post('/v1/admin/jobs/run')
      .set(asAdmin())
      .send({ jobType: 'auth.mail', reason: REASON })
      .expect(404);
    await request(app.http)
      .post('/v1/admin/jobs/run')
      .set(asAdmin())
      .send({ jobType: 'media.purge-raw', window: 'bad window!', reason: REASON })
      .expect(400);
    expect(await auditRows('admin.jobs.run')).toHaveLength(3);
  });

  it('runs a scheduled API type now, and the job runner of the API takes it', async () => {
    const response = await request(app.http)
      .post('/v1/admin/jobs/run')
      .set(asAdmin())
      .send({ jobType: 'idempotency.purge', window: 'manual-int', reason: REASON })
      .expect(202);
    const id = response.body.jobId as string;
    const deadline = Date.now() + 30_000;
    let state: string | undefined;
    while (Date.now() < deadline) {
      state = (await probe.getJobById('idempotency.purge', id))?.state;
      if (state === 'completed' || state === 'failed') break;
      await new Promise((resolve) => setTimeout(resolve, 200));
    }
    expect(state).toBe('completed');
  });

  describe('access (RN48)', () => {
    const routes = (): { method: 'get' | 'post'; path: string; body?: object }[] => [
      { method: 'get', path: '/v1/admin/jobs/overview' },
      { method: 'get', path: '/v1/admin/jobs' },
      { method: 'get', path: `/v1/admin/jobs/${QUEUE}/${ids.completed}` },
      {
        method: 'post',
        path: '/v1/admin/jobs/run',
        body: { jobType: 'media.purge-raw', reason: REASON },
      },
      {
        method: 'post',
        path: `/v1/admin/jobs/${QUEUE}/${ids.completed}/retry`,
        body: { reason: REASON },
      },
      {
        method: 'post',
        path: `/v1/admin/jobs/${QUEUE}/${ids.completed}/cancel`,
        body: { reason: REASON },
      },
    ];

    it('refuses PLATFORM_SUPPORT, a tenant user, and an anonymous caller', async () => {
      for (const route of routes()) {
        for (const token of [supportToken, trainerToken]) {
          const denied = await request(app.http)
            [route.method](route.path)
            .set('Authorization', `Bearer ${token}`)
            .send(route.body ?? {});
          expect(denied.status, `${route.method} ${route.path}`).toBe(403);
          expect(denied.body.code).toBe('FORBIDDEN');
        }
        await request(app.http)
          [route.method](route.path)
          .send(route.body ?? {})
          .expect(401);
      }
    });

    it('refuses a PLATFORM_ADMIN that did not complete the MFA (the platform login gives no access token)', async () => {
      await request(app.http)
        .post('/v1/admin/users')
        .set(asAdmin())
        .send({
          name: 'Admin Dois',
          email: 'admin-2-jobs@test.local',
          password: 'AdminPassword123!',
          roleKey: 'PLATFORM_ADMIN',
        })
        .expect(201);
      const login = await request(app.http)
        .post('/v1/auth/login')
        .send({ email: 'admin-2-jobs@test.local', password: 'AdminPassword123!' })
        .expect(403);
      expect(login.body.code).toBe('MFA_REQUIRED');
      expect(login.body.accessToken).toBeUndefined();
      for (const route of routes()) {
        const refused = await request(app.http)
          [route.method](route.path)
          .set('Authorization', `Bearer ${login.body.mfaToken}`)
          .send(route.body ?? {});
        expect(refused.status, `${route.method} ${route.path}`).toBe(401);
      }
    });
  });
});
