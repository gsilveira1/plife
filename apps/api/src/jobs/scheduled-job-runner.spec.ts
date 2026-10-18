import type { Job } from 'pg-boss';
import pino from 'pino';
import { describe, expect, it, vi } from 'vitest';
import type { PgBoss } from './boss';
import type { JobKind, JobMetrics, JobOutcome, RunnableJobType } from './job-runner';
import { ScheduledJobRunner } from './scheduled-job-runner';
import type { ScheduledJobHandlers } from './scheduled-job-runner';

type Settle = (jobs: Job<unknown>[]) => Promise<unknown>;

const NOW = new Date('2026-10-18T09:20:00Z');
const TENANT = '11111111-1111-4111-8111-111111111111';
const SETTINGS = { retryLimit: 3, retryDelaySeconds: 30, pollIntervalSeconds: 2 };

function fakeBoss() {
  const workers = new Map<string, Settle>();
  const calls: string[] = [];
  const boss = {
    getQueue: vi.fn(async () => null),
    createQueue: vi.fn(async (name: string) => void calls.push(`create ${name}`)),
    updateQueue: vi.fn(),
    work: vi.fn(async (name: string, options: unknown, handler: Settle) => {
      calls.push(`work ${name} ${JSON.stringify(options)}`);
      workers.set(name, handler);
    }),
    schedule: vi.fn(async (name: string, cron: string, _data: unknown, options: unknown) => {
      calls.push(`schedule ${name} ${cron} ${JSON.stringify(options)}`);
    }),
    insert: vi.fn(async (_name: string, jobs: { id: string; singletonKey: string }[]) =>
      jobs.map((job) => job.id),
    ),
  };
  return { boss, workers, calls };
}

function recorder(): JobMetrics & { runs: [RunnableJobType, JobKind, JobOutcome][] } {
  const runs: [RunnableJobType, JobKind, JobOutcome][] = [];
  return { runs, recordRun: (type, kind, outcome) => void runs.push([type, kind, outcome]) };
}

const job = (data: unknown): Job<unknown> =>
  ({ id: 'job-1', data, retryCount: 0 }) as unknown as Job<unknown>;

async function registered(handlers: Partial<ScheduledJobHandlers> = {}) {
  const { boss, workers, calls } = fakeBoss();
  const metrics = recorder();
  const runner = new ScheduledJobRunner(SETTINGS, pino({ level: 'silent' }), metrics, () => NOW);
  const full: ScheduledJobHandlers = {
    cron: '*/15 * * * *',
    listTargets: vi.fn(async () => [TENANT, null]),
    runTarget: vi.fn(async () => ({ swept: 2 })),
    ...handlers,
  };
  await runner.registerScheduled(boss as unknown as PgBoss, 'media.sweep-pending', full);
  return { boss, workers, calls, metrics, handlers: full };
}

describe('ScheduledJobRunner (finding R-A12)', () => {
  it('creates the queues, subscribes the two workers, and writes the UTC cron, in this order', async () => {
    const { calls } = await registered();
    const options = JSON.stringify({
      batchSize: 1,
      perJobResults: true,
      pollingIntervalSeconds: 2,
    });
    expect(calls).toEqual([
      'create media.sweep-pending.dlq',
      'create media.sweep-pending',
      'create media.sweep-pending.tenant',
      `work media.sweep-pending ${options}`,
      `work media.sweep-pending.tenant ${options}`,
      'schedule media.sweep-pending */15 * * * * {"tz":"UTC"}',
    ]);
  });

  it('runs the primary job in the window of now and sends one child job for each target', async () => {
    const { workers, boss, handlers, metrics } = await registered();
    const settlements = await workers.get('media.sweep-pending')!([job({})]);
    expect(handlers.listTargets).toHaveBeenCalledWith(NOW);
    expect(settlements).toEqual([
      {
        id: 'job-1',
        status: 'completed',
        output: { window: '20261018T0915', targets: 2, enqueued: 2, skipped: 0 },
      },
    ]);
    const [queue, children] = boss.insert.mock.calls[0]!;
    expect(queue).toBe('media.sweep-pending.tenant');
    expect(children.map((child) => child.singletonKey)).toEqual([
      `media.sweep-pending:${TENANT}:20261018T0915`,
      'media.sweep-pending:platform:20261018T0915',
    ]);
    expect(metrics.runs).toEqual([['media.sweep-pending', 'primary', 'completed']]);
  });

  it('uses the window of the payload, and sends a bad payload to the dead-letter queue', async () => {
    const { workers } = await registered();
    const primary = workers.get('media.sweep-pending')!;
    const [forced] = (await primary([job({ window: 'manual-1' })])) as { output: object }[];
    expect(forced!.output).toMatchObject({ window: 'manual-1' });
    const [bad] = (await primary([job({ window: 'bad window' })])) as { status: string }[];
    expect(bad!.status).toBe('deadletter');
  });

  it('runs a child job with its parsed payload and keeps the tenant and the window in the output', async () => {
    const { workers, handlers } = await registered();
    const child = workers.get('media.sweep-pending.tenant')!;
    const [done] = (await child([job({ tenantId: TENANT, window: '20261018T0915' })])) as unknown[];
    expect(handlers.runTarget).toHaveBeenCalledWith({ tenantId: TENANT, window: '20261018T0915' });
    expect(done).toMatchObject({
      status: 'completed',
      output: { tenantId: TENANT, window: '20261018T0915', swept: 2 },
    });
    const [bad] = (await child([job({ tenantId: TENANT })])) as { status: string }[];
    expect(bad!.status).toBe('deadletter');
  });

  it('gives the retry policy of the settings', () => {
    const runner = new ScheduledJobRunner(
      SETTINGS,
      pino({ level: 'silent' }),
      recorder(),
      () => NOW,
    );
    expect(runner.retryPolicy).toEqual({ retryLimit: 3, retryDelaySeconds: 30 });
  });
});
