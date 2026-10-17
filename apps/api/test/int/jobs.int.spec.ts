import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { Clock } from '../../src/common/clock';
import { createTestApp, createTestDatabase, insertClient, registerTrainer } from './harness';
import type { TestApp, TestDatabase, TrainerSession } from './harness';
import type { JobsService as JobsServiceType } from '../../src/jobs/jobs.service';
import type { PgBoss } from '../../src/jobs/boss';

/** A fixed clock, so that the two runs of the test are in the same window. */
class FixedClock extends Clock {
  constructor(private readonly fixed: Date) {
    super();
  }
  override now(): Date {
    return new Date(this.fixed);
  }
}

const HOUR_MS = 3600 * 1000;
const TYPE = 'anamnesis.expire';
const TENANT_QUEUE = 'anamnesis.expire.tenant';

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
    await new Promise((resolve) => setTimeout(resolve, 200));
  }
}

describe('job runner (pg-boss, finding A6)', () => {
  let db: TestDatabase;
  let app: TestApp;
  let jobs: JobsServiceType;
  let probe: PgBoss;
  let trainerA: TrainerSession;
  let trainerB: TrainerSession;
  let tenantIds: string[];
  let expiredId: string;
  let openId: string;
  let closed = false;
  const now = new Date();

  beforeAll(async () => {
    db = await createTestDatabase();
    // The deploy step, with the migration role (here the owner of the test database).
    const { installJobsSchema } = await import('../../src/jobs/jobs-schema.js');
    const installed = await installJobsSchema(db.ownerUrl);
    expect(installed.version).toBeGreaterThan(0);

    app = await createTestApp(db, {
      env: {
        JOBS_ENABLED: 'true',
        JOBS_POLL_INTERVAL_SECONDS: '0.5',
        // The cron must not send a primary job during the test.
        JOBS_CRON_ANAMNESIS_EXPIRE: '0 0 1 1 *',
        JOBS_CRON_CLIENTS_ANONYMIZE: '0 0 1 1 *',
        JOBS_CRON_IDEMPOTENCY_PURGE: '0 0 1 1 *',
      },
      modules: async () => [(await import('../../src/jobs/jobs.module.js')).JobsModule],
      override: (builder) => builder.overrideProvider(Clock).useValue(new FixedClock(now)),
    });
    const { JobsService } = await import('../../src/jobs/jobs.service.js');
    jobs = app.app.get(JobsService);

    trainerA = await registerTrainer(app.http, 'jobs-a');
    trainerB = await registerTrainer(app.http, 'jobs-b');
    const tenants = await db.owner.tenant.findMany({ select: { id: true } });
    tenantIds = tenants.map((tenant) => tenant.id).sort();

    const template = await db.owner.anamnesisTemplate.findFirstOrThrow({
      where: { tenantId: null },
      select: { id: true, version: true },
    });
    const anamnesisOf = async (trainer: TrainerSession, expiresAt: Date): Promise<string> => {
      const client = await insertClient(db, trainer.tenantId, trainer.userId);
      const row = await db.owner.anamnesis.create({
        data: {
          tenantId: trainer.tenantId,
          clientId: client.id,
          templateId: template.id,
          templateVersion: template.version,
          modalityAtRequest: 'PRESENCIAL',
          requestedById: trainer.userId,
          expiresAt,
        },
        select: { id: true },
      });
      return row.id;
    };
    expiredId = await anamnesisOf(trainerA, new Date(now.getTime() - HOUR_MS));
    openId = await anamnesisOf(trainerB, new Date(now.getTime() + 24 * HOUR_MS));

    // A second pg-boss client that only reads the job tables (no workers, no cron).
    const { createBoss } = await import('../../src/jobs/boss.js');
    probe = createBoss({
      connectionString: db.appUrl,
      applicationName: 'jobs-int-probe',
      migrate: false,
      worker: false,
      max: 1,
    });
    await probe.start();
  });

  afterAll(async () => {
    await probe?.stop({ graceful: false });
    if (!closed) await app?.close();
    await db?.drop();
  });

  async function runPrimary(): Promise<Record<string, unknown>> {
    const id = await jobs.trigger(TYPE);
    expect(id).toEqual(expect.any(String));
    const primary = await waitFor(async () => {
      const job = await probe.getJobById<object>(TYPE, id!);
      return job && job.state !== 'created' && job.state !== 'active' ? job : undefined;
    }, 'the primary job settles');
    expect(primary.state).toBe('completed');
    return primary.output as Record<string, unknown>;
  }

  async function settledChildren() {
    return waitFor(async () => {
      const children = await probe.findJobs<{ tenantId: string; window: string }>(TENANT_QUEUE);
      const settled = children.every((job) => !['created', 'active', 'retry'].includes(job.state));
      return children.length === tenantIds.length && settled ? children : undefined;
    }, 'all the child jobs settle');
  }

  it('starts pg-boss with the API role and creates the queues', async () => {
    expect(jobs.state).toBe('running');
    expect(await probe.getQueue(TENANT_QUEUE)).toMatchObject({
      policy: 'exclusive',
      deadLetter: 'anamnesis.expire.dlq',
    });
    expect(tenantIds).toEqual(expect.arrayContaining([trainerA.tenantId, trainerB.tenantId]));
  });

  it('runs one child job for each tenant, and the child does the tenant work', async () => {
    const output = await runPrimary();
    const window = output['window'] as string;
    expect(output).toEqual({
      window,
      targets: tenantIds.length,
      enqueued: tenantIds.length,
      skipped: 0,
    });

    const children = await settledChildren();
    expect(children.map((job) => job.data.tenantId).sort()).toEqual(tenantIds);
    for (const child of children) {
      expect(child.state).toBe('completed');
      expect(child.singletonKey).toBe(`${TYPE}:${child.data.tenantId}:${window}`);
    }
    const ofA = children.find((job) => job.data.tenantId === trainerA.tenantId);
    expect(ofA?.output).toMatchObject({ tenantId: trainerA.tenantId, expired: 1 });

    const rows = await db.owner.anamnesis.findMany({
      where: { id: { in: [expiredId, openId] } },
      select: { id: true, status: true },
    });
    expect(Object.fromEntries(rows.map((row) => [row.id, row.status]))).toEqual({
      [expiredId]: 'EXPIRED',
      [openId]: 'PENDING',
    });
  });

  it('does not send a second child job for a tenant in the same window', async () => {
    const output = await runPrimary();
    expect(output).toMatchObject({
      targets: tenantIds.length,
      enqueued: 0,
      skipped: tenantIds.length,
    });
    const children = await settledChildren();
    expect(children).toHaveLength(tenantIds.length);
  });

  it('stops pg-boss when the application closes (drain)', async () => {
    await app.close();
    closed = true;
    expect(jobs.state).toBe('stopped');
  });
});
