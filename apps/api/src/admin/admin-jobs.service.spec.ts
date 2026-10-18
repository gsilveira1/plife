import { describe, expect, it, vi } from 'vitest';
import type { AuditService } from '../audit/audit.service';
import type { UserPrincipal } from '../authz/principal';
import { Clock } from '../common/clock';
import { ConflictError, DomainError, NotFoundError } from '../common/errors/domain-error';
import { loadConfig } from '../config/app-config';
import type { JobsService } from '../jobs/jobs.service';
import type { AdminJobCommands, AdminJobsBoss } from './admin-jobs-boss';
import { affectedOf, commandConflict } from './admin-jobs-boss';
import { listFrom } from './admin-jobs-store';
import type { AdminJobsStore, JobDetailRow } from './admin-jobs-store';
import { ACTION_STATES, AdminJobsService, failureOutcome } from './admin-jobs.service';
import type { PlatformPrisma } from './platform-prisma';

const BASE = {
  NODE_ENV: 'development',
  DATABASE_URL: 'postgresql://u:p@localhost:1/db',
  DATABASE_URL_ADMIN: 'postgresql://a:p@localhost:1/db',
  JWT_PRIVATE_KEY: 'private',
  JWT_PUBLIC_KEY: 'public',
  PUBLIC_WEB_URL: 'http://localhost:4321',
  ENCRYPTION_MASTER_KEY: Buffer.alloc(32, 1).toString('base64'),
  LOG_LEVEL: 'silent',
};

const ADMIN = { kind: 'user', userId: 'a7c1c1d2-0000-4000-8000-000000000001' } as UserPrincipal;
const JOB_ID = '5d0b0d7e-3a8c-4c2a-9a55-0d6f5d1e2b01';
const QUEUE = 'anamnesis.expire.tenant';
const REASON = 'Operator ticket 42: retry after the fix';

function job(state: JobDetailRow['state'], data: unknown = {}): JobDetailRow {
  return {
    id: JOB_ID,
    queue: QUEUE,
    state,
    singletonKey: null,
    tenantId: null,
    retryCount: 0,
    retryLimit: 3,
    createdOn: new Date('2026-10-18T10:00:00Z'),
    startedOn: null,
    completedOn: null,
    data,
    output: null,
  };
}

function setup(
  options: { enabled?: boolean; states?: JobDetailRow['state'][]; affected?: number } = {},
) {
  const states = [...(options.states ?? ['failed', 'retry'])];
  const store = {
    find: vi.fn(() => {
      const state = states.shift();
      return Promise.resolve(state ? job(state) : null);
    }),
    stats: vi.fn(() => Promise.resolve(new Map())),
    list: vi.fn(),
  };
  const commands: AdminJobCommands = {
    queueExists: vi.fn(() => Promise.resolve(true)),
    retry: vi.fn(() => Promise.resolve(options.affected ?? 1)),
    cancel: vi.fn(() => Promise.resolve(options.affected ?? 1)),
    sendPrimary: vi.fn((_type: string, _window: string | undefined, id: string) =>
      Promise.resolve(id),
    ),
  };
  const boss = {
    enabled: options.enabled ?? true,
    commands: vi.fn(() => Promise.resolve(commands)),
  };
  const audit = { record: vi.fn(() => Promise.resolve({ id: 'audit-1' })) };
  // The fake transaction runs the callback; a throw in it is the rollback.
  const platform = { db: { $transaction: vi.fn((fn: (tx: unknown) => unknown) => fn({})) } };
  const service = new AdminJobsService(
    loadConfig(BASE),
    store as unknown as AdminJobsStore,
    boss as unknown as AdminJobsBoss,
    { state: 'running' } as JobsService,
    platform as unknown as PlatformPrisma,
    audit as unknown as AuditService,
    new Clock(),
  );
  return { service, store, commands, boss, audit };
}

describe('AdminJobsService actions', () => {
  it('retries a failed job, writes the audit row with the reason, and gives the auditId', async () => {
    const { service, commands, audit } = setup();
    const result = await service.retry(ADMIN, QUEUE, JOB_ID, REASON);
    expect(commands.retry).toHaveBeenCalledWith(QUEUE, JOB_ID);
    expect(audit.record).toHaveBeenCalledWith(
      expect.objectContaining({
        tenantId: null,
        actorId: ADMIN.userId,
        action: 'admin.jobs.retry',
        targetId: JOB_ID,
        reason: `${QUEUE} (failed): ${REASON}`,
      }),
      {},
    );
    expect(result).toEqual({
      job: expect.objectContaining({ state: 'retry' }),
      auditId: 'audit-1',
    });
  });

  it.each([['created'], ['retry'], ['active'], ['completed'], ['cancelled']] as const)(
    'refuses to retry a %s job with 409 JOB_STATE_CONFLICT and writes no audit row',
    async (state) => {
      const { service, commands, audit } = setup({ states: [state] });
      await expect(service.retry(ADMIN, QUEUE, JOB_ID, REASON)).rejects.toMatchObject({
        code: 'JOB_STATE_CONFLICT',
        status: 409,
      });
      expect(commands.retry).not.toHaveBeenCalled();
      expect(audit.record).not.toHaveBeenCalled();
    },
  );

  it.each([['completed'], ['cancelled'], ['failed'], ['active']] as const)(
    'refuses to cancel a %s job with 409',
    async (state) => {
      const { service, commands } = setup({ states: [state] });
      await expect(service.cancel(ADMIN, QUEUE, JOB_ID, REASON)).rejects.toBeInstanceOf(
        ConflictError,
      );
      expect(commands.cancel).not.toHaveBeenCalled();
    },
  );

  it.each([['created'], ['retry']] as const)('cancels a %s job', async (state) => {
    const { service, commands, audit } = setup({ states: [state, 'cancelled'] });
    const result = await service.cancel(ADMIN, QUEUE, JOB_ID, REASON);
    expect(commands.cancel).toHaveBeenCalledWith(QUEUE, JOB_ID);
    expect(audit.record).toHaveBeenCalledWith(
      expect.objectContaining({ action: 'admin.jobs.cancel' }),
      {},
    );
    expect(result.job.state).toBe('cancelled');
  });

  it('gives 409 and rolls back the audit row when pg-boss changed no job (a race)', async () => {
    const { service, audit } = setup({ affected: 0 });
    await expect(service.retry(ADMIN, QUEUE, JOB_ID, REASON)).rejects.toMatchObject({
      code: 'JOB_STATE_CONFLICT',
    });
    // The audit insert ran inside the transaction that the throw rolled back.
    expect(audit.record).toHaveBeenCalledTimes(1);
  });

  it('gives 404 for an unknown queue and for an unknown job', async () => {
    const { service } = setup({ states: [] });
    await expect(service.retry(ADMIN, 'other.queue', JOB_ID, REASON)).rejects.toBeInstanceOf(
      NotFoundError,
    );
    await expect(service.cancel(ADMIN, QUEUE, JOB_ID, REASON)).rejects.toBeInstanceOf(
      NotFoundError,
    );
    await expect(service.detail('other.queue', JOB_ID)).rejects.toBeInstanceOf(NotFoundError);
    await expect(service.list({ queue: 'other.queue', limit: 20 })).rejects.toBeInstanceOf(
      NotFoundError,
    );
  });

  it('answers 503 JOBS_DISABLED for each action when the job runner is off', async () => {
    const { service, boss, audit } = setup({ enabled: false });
    for (const call of [
      () => service.retry(ADMIN, QUEUE, JOB_ID, REASON),
      () => service.cancel(ADMIN, QUEUE, JOB_ID, REASON),
      () => service.run(ADMIN, { jobType: 'anamnesis.expire', reason: REASON }),
    ]) {
      await expect(call()).rejects.toMatchObject({ code: 'JOBS_DISABLED', status: 503 });
    }
    expect(boss.commands).not.toHaveBeenCalled();
    expect(audit.record).not.toHaveBeenCalled();
  });
});

describe('AdminJobsService run now', () => {
  it('sends the primary job with the window, with the audit id and the job id', async () => {
    const { service, commands, audit } = setup();
    const result = await service.run(ADMIN, {
      jobType: 'clients.anonymize',
      window: 'manual-1',
      reason: REASON,
    });
    expect(commands.sendPrimary).toHaveBeenCalledWith(
      'clients.anonymize',
      'manual-1',
      expect.any(String),
    );
    expect(result.queue).toBe('clients.anonymize');
    expect(result.auditId).toBe('audit-1');
    expect(audit.record).toHaveBeenCalledWith(
      expect.objectContaining({
        action: 'admin.jobs.run',
        targetId: result.jobId,
        reason: `clients.anonymize (window: manual-1): ${REASON}`,
      }),
      {},
    );
  });

  it('sends an empty payload without a window and gives a null jobId when pg-boss inserted nothing', async () => {
    const { service, commands } = setup();
    vi.mocked(commands.sendPrimary).mockResolvedValueOnce(null);
    const result = await service.run(ADMIN, { jobType: 'media.purge-raw', reason: REASON });
    expect(commands.sendPrimary).toHaveBeenCalledWith(
      'media.purge-raw',
      undefined,
      expect.any(String),
    );
    expect(result.jobId).toBeNull();
  });

  it('gives 404 for a type that is not a scheduled or media type', async () => {
    const { service, commands } = setup();
    await expect(
      service.run(ADMIN, { jobType: 'auth.mail', reason: REASON }),
    ).rejects.toBeInstanceOf(NotFoundError);
    await expect(
      service.run(ADMIN, { jobType: 'unknown.type', reason: REASON }),
    ).rejects.toBeInstanceOf(NotFoundError);
    expect(commands.sendPrimary).not.toHaveBeenCalled();
  });

  it('gives 404 when the primary queue does not exist yet', async () => {
    const { service, commands, audit } = setup();
    vi.mocked(commands.queueExists).mockResolvedValueOnce(false);
    await expect(
      service.run(ADMIN, { jobType: 'media.sweep-pending', reason: REASON }),
    ).rejects.toBeInstanceOf(NotFoundError);
    expect(audit.record).not.toHaveBeenCalled();
  });
});

describe('AdminJobsService overview', () => {
  it('lists every catalog queue with zero counts when no job exists, and the runner state', async () => {
    const { service, store } = setup();
    const overview = await service.overview();
    expect(store.stats).toHaveBeenCalledTimes(1);
    expect(overview.runnerState).toBe('running');
    expect(overview.queues.length).toBeGreaterThan(0);
    for (const queue of overview.queues) {
      expect(Object.values(queue.counts).every((count) => count === 0)).toBe(true);
    }
  });
});

describe('helpers', () => {
  it('maps the errors to the outcome label of the metric', () => {
    expect(failureOutcome(new NotFoundError())).toBe('not_found');
    expect(failureOutcome(new ConflictError('x', 'JOB_STATE_CONFLICT'))).toBe('conflict');
    expect(failureOutcome(new DomainError('JOBS_DISABLED', 503, 'x'))).toBe('disabled');
    expect(failureOutcome(new Error('boom'))).toBe('error');
  });

  it('reads the affected count of a pg-boss answer and refuses an answer without it', () => {
    expect(affectedOf({ jobs: ['a'], requested: 1, affected: 1 })).toBe(1);
    expect(affectedOf({ affected: 0 })).toBe(0);
    expect(() => affectedOf({})).toThrow(/affected/);
    expect(() => affectedOf(null)).toThrow(/affected/);
  });

  it('allows a retry only for failed jobs and a cancel only for jobs that do not run', () => {
    expect(ACTION_STATES.retry).toEqual(['failed']);
    expect(ACTION_STATES.cancel).toEqual(['created', 'retry']);
  });

  it('gives every job list a time range of 7 days when the query has no from date (P2-A4)', () => {
    const now = new Date('2026-10-18T12:00:00.000Z');
    expect(listFrom({}, now)).toBe('2026-10-11T12:00:00.000Z');
    expect(listFrom({ to: '2026-10-01T00:00:00.000Z' }, now)).toBe('2026-09-24T00:00:00.000Z');
    expect(listFrom({ from: '2026-01-01T00:00:00.000Z' }, now)).toBe('2026-01-01T00:00:00.000Z');
  });

  it('maps a unique violation of a pg-boss command to 409 JOB_STATE_CONFLICT', () => {
    const unique = Object.assign(new Error('duplicate key value'), { code: '23505' });
    expect(commandConflict(unique)).toMatchObject({ code: 'JOB_STATE_CONFLICT', status: 409 });
    expect(commandConflict(new Error('boom'))).toBeNull();
  });
});
