import pino from 'pino';
import { describe, expect, it } from 'vitest';
import { runJob } from './job-runner';
import type { JobKind, JobMetrics, JobOutcome } from './job-runner';
import type { JobType } from './job-definitions';

function recorder(): JobMetrics & { runs: [JobType, JobKind, JobOutcome][] } {
  const runs: [JobType, JobKind, JobOutcome][] = [];
  return { runs, recordRun: (type, kind, outcome) => void runs.push([type, kind, outcome]) };
}

const logger = pino({ level: 'silent' });
const transient = (): Error => Object.assign(new Error('serialization'), { code: 'P2034' });

function options(metrics: JobMetrics) {
  return {
    type: 'anamnesis.expire' as const,
    kind: 'tenant' as const,
    retryLimit: 3,
    logger,
    metrics,
  };
}

describe('runJob', () => {
  it('completes the job with the output of the handler', async () => {
    const metrics = recorder();
    const result = await runJob({ id: 'j1', data: {}, retryCount: 0 }, options(metrics), () =>
      Promise.resolve({ expired: 2 }),
    );
    expect(result).toEqual({ id: 'j1', status: 'completed', output: { expired: 2 } });
    expect(metrics.runs).toEqual([['anamnesis.expire', 'tenant', 'completed']]);
  });

  it('fails a transient error before the last attempt, so pg-boss retries it', async () => {
    const metrics = recorder();
    const result = await runJob({ id: 'j1', data: {}, retryCount: 2 }, options(metrics), () =>
      Promise.reject(transient()),
    );
    expect(result.status).toBe('failed');
    expect(result.output).toMatchObject({ transient: true, errorCodes: ['P2034'] });
    expect(metrics.runs[0]?.[2]).toBe('retry');
  });

  it('dead-letters a transient error on the last attempt', async () => {
    const metrics = recorder();
    const result = await runJob({ id: 'j1', data: {}, retryCount: 3 }, options(metrics), () =>
      Promise.reject(transient()),
    );
    expect(result).toMatchObject({ status: 'deadletter', output: { reason: 'retries exhausted' } });
    expect(metrics.runs[0]?.[2]).toBe('deadletter');
  });

  it('dead-letters a permanent error at once, with no message in the output', async () => {
    const metrics = recorder();
    const result = await runJob({ id: 'j1', data: {}, retryCount: 0 }, options(metrics), () =>
      Promise.reject(new Error('the name Maria is not valid')),
    );
    expect(result).toMatchObject({ status: 'deadletter', output: { reason: 'permanent error' } });
    expect(JSON.stringify(result.output)).not.toContain('Maria');
    expect(metrics.runs[0]?.[2]).toBe('deadletter');
  });

  it('dead-letters with a retry limit of 0', async () => {
    const metrics = recorder();
    const result = await runJob(
      { id: 'j1', data: {}, retryCount: 0 },
      { ...options(metrics), retryLimit: 0 },
      () => Promise.reject(transient()),
    );
    expect(result.status).toBe('deadletter');
  });
});
