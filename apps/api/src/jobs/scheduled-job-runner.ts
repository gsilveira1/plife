import type { Job } from 'pg-boss';
import type { Logger } from 'pino';
import { ensureQueues } from './boss';
import type { PgBoss, RetryPolicy } from './boss';
import { fanOut } from './fan-out';
import type { JobInserter } from './fan-out';
import {
  JOB_WINDOW,
  parsePrimaryData,
  parseTenantData,
  queueNames,
  windowOf,
} from './job-definitions';
import type { JobTarget, JobType, TenantJobData } from './job-definitions';
import { errorSummary } from './job-errors';
import { runJob } from './job-runner';
import type { JobKind, JobMetrics, JobSettlement, RunnableJobType } from './job-runner';

/** The settings of the job runtime of one process (`JOBS_*` of the app config). */
export interface JobRuntimeSettings {
  retryLimit: number;
  retryDelaySeconds: number;
  pollIntervalSeconds: number;
}

/** The work of one scheduled job type: the targets of the primary job and the work of one child job. */
export interface ScheduledJobHandlers {
  cron: string;
  /** The targets with work at `now` (one child job for each target in the window). */
  listTargets(now: Date): Promise<readonly JobTarget[]>;
  /** The work of one target. It returns the counts that pg-boss keeps (counts and ids only, RC05). */
  runTarget(data: TenantJobData): Promise<Record<string, unknown>>;
}

/**
 * The pg-boss runner logic that the API job runner (`JobsService`) and the media worker
 * (`MediaJobsService`) share (finding R-A12). It does not own the pg-boss client: each service starts and
 * stops its own client, with its own process role (`JOBS_ROLE`), its own queues, and its own metric of the
 * runtime errors. This class keeps one copy of the work options, the retry policy, the settlement through
 * `runJob` (retry classification, logs, and `personallife.jobs.*` metrics), and the primary and child jobs
 * of a scheduled type.
 */
export class ScheduledJobRunner {
  constructor(
    private readonly settings: JobRuntimeSettings,
    private readonly logger: Logger,
    private readonly metrics: JobMetrics,
    private readonly now: () => Date,
  ) {}

  get retryPolicy(): RetryPolicy {
    return {
      retryLimit: this.settings.retryLimit,
      retryDelaySeconds: this.settings.retryDelaySeconds,
    };
  }

  /** The options of `boss.work`: one job for each fetch, and one settlement for each job. */
  workOptions() {
    return {
      batchSize: 1,
      perJobResults: true,
      pollingIntervalSeconds: this.settings.pollIntervalSeconds,
    } as const;
  }

  /** Runs the fetched jobs through `runJob` and gives pg-boss their settlements. */
  settle(
    jobs: Job<unknown>[],
    type: RunnableJobType,
    kind: JobKind,
    work: (job: Job<unknown>) => Promise<Record<string, unknown>>,
  ): Promise<JobSettlement[]> {
    const options = {
      type,
      kind,
      retryLimit: this.settings.retryLimit,
      logger: this.logger,
      metrics: this.metrics,
    };
    return Promise.all(
      jobs.map((job) =>
        runJob({ id: job.id, data: job.data, retryCount: job.retryCount }, options, () =>
          work(job),
        ),
      ),
    );
  }

  /**
   * Creates the queues of `type`, subscribes the primary and the child workers, and writes the cron of the
   * primary job (UTC). All the steps are idempotent.
   */
  async registerScheduled(
    boss: PgBoss,
    type: JobType,
    handlers: ScheduledJobHandlers,
  ): Promise<void> {
    const names = queueNames(type);
    await ensureQueues(boss, type, this.retryPolicy);
    await boss.work(names.primary, this.workOptions(), (jobs) =>
      this.settle(jobs, type, 'primary', (job) => this.runPrimary(boss, type, job.data, handlers)),
    );
    await boss.work(names.tenant, this.workOptions(), (jobs) =>
      this.settle(jobs, type, 'tenant', (job) => this.runChild(job.data, handlers)),
    );
    await boss.schedule(names.primary, handlers.cron, {}, { tz: 'UTC' });
  }

  /** The primary job: lists the targets and sends one child job for each target in the window. */
  private async runPrimary(
    inserter: JobInserter,
    type: JobType,
    data: unknown,
    handlers: ScheduledJobHandlers,
  ): Promise<Record<string, unknown>> {
    const parsed = parsePrimaryData(data);
    if (!parsed) throw new Error('The payload of the primary job is not valid');
    const now = this.now();
    const window = parsed.window ?? windowOf(JOB_WINDOW[type], now);
    const targets = await handlers.listTargets(now);
    const result = await fanOut(inserter, type, targets, window);
    return { window, ...result };
  }

  /** The child job: the work of one tenant (or of the platform rows). */
  private async runChild(
    data: unknown,
    handlers: ScheduledJobHandlers,
  ): Promise<Record<string, unknown>> {
    const parsed = parseTenantData(data);
    if (!parsed) throw new Error('The payload of the tenant job is not valid');
    const counts = await handlers.runTarget(parsed);
    return { tenantId: parsed.tenantId, window: parsed.window, ...counts };
  }
}

/** Writes the error log of a runtime error (start, stop, background). The caller counts it in its metric. */
export function logRuntimeError(
  logger: Logger,
  logMessage: string,
  phase: string,
  error: unknown,
): void {
  // pg-boss messages and the start errors carry no personal data (the payloads hold only ids and windows).
  const message = error instanceof Error ? error.message : String(error);
  logger.error({ phase, ...errorSummary(error), message }, logMessage);
}
