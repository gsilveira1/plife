import { metrics } from '@opentelemetry/api';
import type { Logger } from 'pino';
import type {
  AUTH_MAIL_JOB,
  JobType,
  MEDIA_PROCESS_JOB,
  NOTICES_MAIL_JOB,
} from './job-definitions';
import { classifyError, errorSummary } from './job-errors';

/**
 * `event`: a job that the API sends for one item (patch 1: `media.process`; patch 2: `auth.mail`), with no
 * cron and no fan-out.
 */
export type JobKind = 'primary' | 'tenant' | 'event';
/** The names that the runner logs and measures: the scheduled job types and the event jobs. */
export type RunnableJobType =
  JobType | typeof MEDIA_PROCESS_JOB | typeof AUTH_MAIL_JOB | typeof NOTICES_MAIL_JOB;
export type JobOutcome = 'completed' | 'retry' | 'deadletter';

/** The pg-boss settlement of one job (`perJobResults`). */
export interface JobSettlement {
  id: string;
  status: 'completed' | 'failed' | 'deadletter';
  output: Record<string, unknown>;
}

/** The fields of a pg-boss job that the runner reads. */
export interface RunnableJob {
  id: string;
  data: unknown;
  retryCount: number;
}

/** The metric port of the runner. The default writes OpenTelemetry instruments. */
export interface JobMetrics {
  recordRun(type: RunnableJobType, kind: JobKind, outcome: JobOutcome, durationMs: number): void;
}

export class OtelJobMetrics implements JobMetrics {
  private readonly meter = metrics.getMeter('personallife-api');
  private readonly runs = this.meter.createCounter('personallife.jobs.runs', {
    description: 'Job runs by type, kind, and outcome (completed, retry, deadletter)',
  });
  private readonly duration = this.meter.createHistogram('personallife.jobs.duration', {
    description: 'Duration of a job run',
    unit: 'ms',
  });

  recordRun(type: RunnableJobType, kind: JobKind, outcome: JobOutcome, durationMs: number): void {
    const attributes = { 'job.type': type, 'job.kind': kind, 'job.outcome': outcome };
    this.runs.add(1, attributes);
    this.duration.record(durationMs, attributes);
  }
}

export interface RunOptions {
  type: RunnableJobType;
  kind: JobKind;
  /** The retry limit of the queue. A transient error on attempt `retryLimit` goes to the dead-letter queue. */
  retryLimit: number;
  logger: Logger;
  metrics: JobMetrics;
  now?: () => number;
}

/**
 * Runs one job and returns its settlement:
 * - the handler resolves: `completed`, with the counts as output;
 * - a transient error (see `job-errors.ts`) before the last attempt: `failed`, and pg-boss retries it;
 * - a transient error on the last attempt, or a permanent error: `deadletter` at once.
 * Each outcome other than `completed` writes an error or a warning log and a metric.
 */
export async function runJob(
  job: RunnableJob,
  options: RunOptions,
  handler: () => Promise<Record<string, unknown>>,
): Promise<JobSettlement> {
  const clock = options.now ?? Date.now;
  const started = clock();
  const logger = options.logger.child({
    jobType: options.type,
    jobKind: options.kind,
    jobId: job.id,
    retryCount: job.retryCount,
  });
  const finish = (outcome: JobOutcome): number => {
    const durationMs = clock() - started;
    options.metrics.recordRun(options.type, options.kind, outcome, durationMs);
    return durationMs;
  };
  try {
    const output = await handler();
    const durationMs = finish('completed');
    logger.info({ ...output, durationMs }, 'job completed');
    return { id: job.id, status: 'completed', output };
  } catch (error) {
    const summary = errorSummary(error);
    const transient = classifyError(error) === 'transient';
    if (transient && job.retryCount < options.retryLimit) {
      const durationMs = finish('retry');
      logger.warn(
        { ...summary, durationMs },
        'job failed with a transient error; pg-boss retries it',
      );
      return { id: job.id, status: 'failed', output: { ...summary, transient } };
    }
    const durationMs = finish('deadletter');
    const reason = transient ? 'retries exhausted' : 'permanent error';
    logger.error({ ...summary, durationMs, reason }, 'job sent to the dead-letter queue');
    return { id: job.id, status: 'deadletter', output: { ...summary, transient, reason } };
  }
}

/** The injection token of the job metrics, and its default provider (OpenTelemetry). */
export const JOB_METRICS = Symbol('JOB_METRICS');
export const jobMetricsProvider = { provide: JOB_METRICS, useClass: OtelJobMetrics };
