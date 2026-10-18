import { Inject, Injectable } from '@nestjs/common';
import type { OnApplicationBootstrap, OnModuleDestroy } from '@nestjs/common';
import { metrics } from '@opentelemetry/api';
import type { Job } from 'pg-boss';
import { Clock } from '../common/clock';
import { APP_CONFIG } from '../config/app-config';
import type { AppConfig } from '../config/app-config';
import { getLogger } from '../telemetry/logger';
import { PgBoss, createBoss, ensureQueues } from './boss';
import { sendPrimary } from './enqueue';
import { EventJobs } from './event-jobs';
import type { EventJobDefinition } from './event-jobs';
import { configureEventQueues } from './event-queues';
import { fanOut } from './fan-out';
import type { JobInserter } from './fan-out';
import type { JobType, ScheduledJobType } from './job-definitions';
import {
  JOB_WINDOW,
  SCHEDULED_JOB_TYPES,
  parsePrimaryData,
  parseTenantData,
  queueNames,
  windowOf,
} from './job-definitions';
import { errorSummary } from './job-errors';
import { JOB_METRICS, jobMetricsProvider, runJob } from './job-runner';
import type { JobKind, JobMetrics, JobSettlement, RunnableJobType } from './job-runner';
import { TenantJobs } from './tenant-jobs';

// The token and the provider live in `job-runner.ts`, so the media worker does not import this file.
export { JOB_METRICS, jobMetricsProvider };

export type JobsState = 'disabled' | 'starting' | 'running' | 'failed' | 'stopped';

const meter = metrics.getMeter('personallife-api');
const runtimeErrors = meter.createCounter('personallife.jobs.runtime_errors', {
  description: 'Errors of the pg-boss runtime (start failures and background errors)',
});

/**
 * The job runner (finding A6, HITL decision 2026-10-17). pg-boss runs in the API process:
 * - on bootstrap it starts pg-boss, creates the queues, registers the workers, and writes the schedules;
 * - on shutdown it stops the workers and waits for the active jobs (drain), before Prisma disconnects;
 * - if pg-boss cannot start, the API continues without jobs (graceful degradation), with an error log and
 *   the metric `personallife.jobs.runtime_errors`.
 * Patch 1: it registers the scheduled tenant jobs only when `JOBS_ROLE` is `api` or `all`. The media jobs
 * belong to `MediaJobsService` (the worker).
 * Patch 2: with the same roles it also runs the event jobs of `EventJobs` (`auth.mail`), and it attaches its
 * pg-boss client to `EventJobs`, so that the API can send them.
 */
@Injectable()
export class JobsService implements OnApplicationBootstrap, OnModuleDestroy {
  private readonly logger = getLogger('jobs');
  private boss: PgBoss | undefined;
  private currentState: JobsState = 'stopped';

  constructor(
    @Inject(APP_CONFIG) private readonly config: AppConfig,
    private readonly tenantJobs: TenantJobs,
    private readonly clock: Clock,
    @Inject(JOB_METRICS) private readonly jobMetrics: JobMetrics,
    private readonly eventJobs: EventJobs,
  ) {}

  get state(): JobsState {
    return this.currentState;
  }

  async onApplicationBootstrap(): Promise<void> {
    if (!this.config.jobsEnabled) {
      this.currentState = 'disabled';
      this.logger.info('job runner disabled (JOBS_ENABLED)');
      return;
    }
    this.currentState = 'starting';
    const boss = createBoss({
      connectionString: this.config.DATABASE_URL,
      applicationName: 'personallife-api-jobs',
      migrate: false,
      worker: true,
    });
    boss.on('error', (error: unknown) => this.onRuntimeError('background', error));
    this.boss = boss;
    try {
      await boss.start();
      const types = this.config.runsScheduledJobs ? SCHEDULED_JOB_TYPES : [];
      for (const type of types) await this.registerType(boss, type);
      const events = this.config.runsScheduledJobs ? this.eventJobs.definitions() : [];
      for (const definition of events) await this.registerEvent(boss, definition);
      this.eventJobs.attach(boss);
      this.currentState = 'running';
      this.logger.info(
        { types, events: events.map((event) => event.type), role: this.config.JOBS_ROLE },
        'job runner started',
      );
    } catch (error) {
      this.onRuntimeError('start', error);
      this.currentState = 'failed';
      this.boss = undefined;
      this.eventJobs.detach();
      await boss.stop({ graceful: false }).catch((stopError: unknown) => {
        this.onRuntimeError('stop', stopError);
      });
    }
  }

  /** Runs before the global modules (Prisma) disconnect, so the active jobs can finish. */
  async onModuleDestroy(): Promise<void> {
    const boss = this.boss;
    if (!boss) return;
    this.boss = undefined;
    this.eventJobs.detach();
    const timeout = this.config.JOBS_SHUTDOWN_TIMEOUT_SECONDS * 1000;
    try {
      await boss.stop({ graceful: true, timeout });
      this.logger.info('job runner stopped');
    } catch (error) {
      this.onRuntimeError('stop', error);
    }
    this.currentState = 'stopped';
  }

  /**
   * Sends the primary job of `type` now. Without `window`, the primary job uses the current window, so the
   * children that already ran in this window are skipped. Returns `null` when a primary job of this type
   * is already queued or active.
   */
  async trigger(type: JobType, window?: string): Promise<string | null> {
    if (!this.boss || this.currentState !== 'running') {
      throw new Error(`The job runner is not running (state: ${this.currentState})`);
    }
    return sendPrimary(this.boss, type, window);
  }

  private retryPolicy(): { retryLimit: number; retryDelaySeconds: number } {
    return {
      retryLimit: this.config.JOBS_RETRY_LIMIT,
      retryDelaySeconds: this.config.JOBS_RETRY_DELAY_SECONDS,
    };
  }

  private async registerType(boss: PgBoss, type: ScheduledJobType): Promise<void> {
    const names = queueNames(type);
    await ensureQueues(boss, type, this.retryPolicy());
    const options = {
      batchSize: 1,
      perJobResults: true,
      pollingIntervalSeconds: this.config.JOBS_POLL_INTERVAL_SECONDS,
    } as const;
    await boss.work(names.primary, options, (jobs) =>
      this.settle(jobs, type, 'primary', (data) => this.runPrimary(boss, type, data)),
    );
    await boss.work(names.tenant, options, (jobs) =>
      this.settle(jobs, type, 'tenant', (data) => this.runTenant(type, data)),
    );
    await boss.schedule(names.primary, this.cronOf(type), {}, { tz: 'UTC' });
  }

  /** Patch 2: an event job of a feature module. The queue owner applies the retry options of this process. */
  private async registerEvent(boss: PgBoss, definition: EventJobDefinition): Promise<void> {
    await configureEventQueues(
      boss,
      definition.queues,
      this.retryPolicy(),
      definition.expireInSeconds,
    );
    await boss.work(
      definition.queues.queue,
      {
        batchSize: 1,
        perJobResults: true,
        pollingIntervalSeconds: this.config.JOBS_POLL_INTERVAL_SECONDS,
      },
      (jobs) => this.settle(jobs, definition.type, 'event', (data) => definition.handle(data)),
    );
  }

  private settle(
    jobs: Job<unknown>[],
    type: RunnableJobType,
    kind: JobKind,
    work: (data: unknown) => Promise<Record<string, unknown>>,
  ): Promise<JobSettlement[]> {
    const options = {
      type,
      kind,
      retryLimit: this.config.JOBS_RETRY_LIMIT,
      logger: this.logger,
      metrics: this.jobMetrics,
    };
    return Promise.all(
      jobs.map((job) =>
        runJob({ id: job.id, data: job.data, retryCount: job.retryCount }, options, () =>
          work(job.data),
        ),
      ),
    );
  }

  /** The primary job: lists the targets and sends one child job for each target in the window. */
  private async runPrimary(
    inserter: JobInserter,
    type: ScheduledJobType,
    data: unknown,
  ): Promise<Record<string, unknown>> {
    const parsed = parsePrimaryData(data);
    if (!parsed) throw new Error('The payload of the primary job is not valid');
    const window = parsed.window ?? windowOf(JOB_WINDOW[type], this.clock.now());
    const targets = await this.tenantJobs.handler(type).listTargets();
    const result = await fanOut(inserter, type, targets, window);
    return { window, ...result };
  }

  /** The child job: the work of one tenant (or of the platform rows). */
  private async runTenant(type: ScheduledJobType, data: unknown): Promise<Record<string, unknown>> {
    const parsed = parseTenantData(data);
    if (!parsed) throw new Error('The payload of the tenant job is not valid');
    const counts = await this.tenantJobs.handler(type).run(parsed.tenantId, this.clock.now());
    return { tenantId: parsed.tenantId, window: parsed.window, ...counts };
  }

  private cronOf(type: ScheduledJobType): string {
    switch (type) {
      case 'anamnesis.expire':
        return this.config.JOBS_CRON_ANAMNESIS_EXPIRE;
      case 'clients.anonymize':
        return this.config.JOBS_CRON_CLIENTS_ANONYMIZE;
      case 'idempotency.purge':
        return this.config.JOBS_CRON_IDEMPOTENCY_PURGE;
      case 'registrations.purge':
        return this.config.JOBS_CRON_REGISTRATIONS_PURGE;
    }
  }

  private onRuntimeError(phase: 'start' | 'stop' | 'background', error: unknown): void {
    runtimeErrors.add(1, { 'jobs.phase': phase });
    // pg-boss messages carry no personal data (the payloads hold only ids and windows).
    const message = error instanceof Error ? error.message : String(error);
    this.logger.error({ phase, ...errorSummary(error), message }, 'job runner error');
  }
}
