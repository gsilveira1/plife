import { describe, expect, it } from 'vitest';
import { FAN_OUT_CHUNK, fanOut } from './fan-out';
import type { JobInserter } from './fan-out';
import { jobIdOf, singletonKeyOf } from './job-definitions';

type Inserted = Parameters<JobInserter['insert']>[1][number];

/** A fake of the pg-boss insert: the job id is unique, as the primary key of `pgboss.job`. */
function fakeInserter(): JobInserter & { rows: Map<string, Inserted>; calls: string[] } {
  const rows = new Map<string, Inserted>();
  const calls: string[] = [];
  return {
    rows,
    calls,
    insert(name, jobs) {
      calls.push(name);
      const ids: string[] = [];
      for (const job of jobs) {
        if (rows.has(job.id)) continue;
        rows.set(job.id, job);
        ids.push(job.id);
      }
      return Promise.resolve(ids);
    },
  };
}

const T1 = '11111111-1111-4111-8111-111111111111';
const T2 = '22222222-2222-4222-8222-222222222222';

describe('fanOut', () => {
  it('sends one child job for each tenant with the key <type>:<tenantId>:<window>', async () => {
    const inserter = fakeInserter();
    const result = await fanOut(inserter, 'anamnesis.expire', [T1, T2], '20261017T03');
    expect(result).toEqual({ targets: 2, enqueued: 2, skipped: 0 });
    expect(inserter.calls).toEqual(['anamnesis.expire.tenant']);
    const jobs = [...inserter.rows.values()];
    expect(jobs.map((job) => job.singletonKey)).toEqual([
      `anamnesis.expire:${T1}:20261017T03`,
      `anamnesis.expire:${T2}:20261017T03`,
    ]);
    expect(jobs[0]).toEqual({
      id: jobIdOf(`anamnesis.expire:${T1}:20261017T03`),
      singletonKey: `anamnesis.expire:${T1}:20261017T03`,
      data: { tenantId: T1, window: '20261017T03' },
    });
  });

  it('skips the tenants that already have a job in the same window (idempotent)', async () => {
    const inserter = fakeInserter();
    await fanOut(inserter, 'clients.anonymize', [T1], '20261017');
    const second = await fanOut(inserter, 'clients.anonymize', [T1, T2], '20261017');
    expect(second).toEqual({ targets: 2, enqueued: 1, skipped: 1 });
    expect(inserter.rows.size).toBe(2);
  });

  it('sends a new job in a new window', async () => {
    const inserter = fakeInserter();
    await fanOut(inserter, 'clients.anonymize', [T1], '20261017');
    const next = await fanOut(inserter, 'clients.anonymize', [T1], '20261018');
    expect(next.enqueued).toBe(1);
  });

  it('uses the key "platform" for the target null', async () => {
    const inserter = fakeInserter();
    await fanOut(inserter, 'idempotency.purge', [null, T1], '20261017');
    const keys = [...inserter.rows.values()].map((job) => job.singletonKey);
    expect(keys).toContain('idempotency.purge:platform:20261017');
    expect([...inserter.rows.values()][0]?.data).toEqual({ tenantId: null, window: '20261017' });
  });

  it('inserts in chunks', async () => {
    const inserter = fakeInserter();
    const targets = Array.from(
      { length: FAN_OUT_CHUNK * 2 + 1 },
      (_, index) => `00000000-0000-4000-8000-${String(index).padStart(12, '0')}`,
    );
    const result = await fanOut(inserter, 'anamnesis.expire', targets, '20261017T03');
    expect(inserter.calls).toHaveLength(3);
    expect(result.enqueued).toBe(targets.length);
  });

  it('sends nothing when there are no targets', async () => {
    const inserter = fakeInserter();
    expect(await fanOut(inserter, 'anamnesis.expire', [], 'w')).toEqual({
      targets: 0,
      enqueued: 0,
      skipped: 0,
    });
    expect(inserter.calls).toHaveLength(0);
  });

  it('counts zero when pg-boss returns null', async () => {
    const inserter: JobInserter = { insert: () => Promise.resolve(null) };
    expect((await fanOut(inserter, 'anamnesis.expire', [T1], 'w')).skipped).toBe(1);
  });
});

describe('job keys', () => {
  it('gives the same job id for the same key and a different id for a different key', () => {
    const key = singletonKeyOf('anamnesis.expire', T1, '20261017T03');
    expect(jobIdOf(key)).toBe(jobIdOf(key));
    expect(jobIdOf(key)).not.toBe(jobIdOf(singletonKeyOf('anamnesis.expire', T2, '20261017T03')));
    expect(jobIdOf(key)).toMatch(
      /^[0-9a-f]{8}-[0-9a-f]{4}-5[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/,
    );
  });
});
