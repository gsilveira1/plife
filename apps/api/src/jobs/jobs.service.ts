import { Inject, Injectable } from '@nestjs/common';
import type { OnApplicationBootstrap, OnModuleDestroy } from '@nestjs/common';
import { metrics } from '@opentelemetry/api';
import { Clock } from '../common/clock';
import { RunnerHealth } from '../common/health/runner-health';
import type { RunnerState } from '../common/health/runner-health';
import { APP_CONFIG } from '../config/app-config';
import type { AppConfig } from '../config/app-config';
import { getLogger } from '../telemetry/logger';
import { PgBoss, createBoss } from './boss';
import { sendPrimary } from './enqueue';
import { EventJobs } from './event-jobs';
import type { EventJobDefinition } from './event-jobs';
import { configureEventQueues } from './event-queues';
import type { JobType, ScheduledJobType } from './job-definitions';
import { SCHEDULED_JOB_TYPES } from './job-definitions';
import { JOB_METRICS, jobMetricsProvider } from './job-runner';
import type { JobMetrics } from './job-runner';
import { ScheduledJobRunner, logRuntimeError } from './scheduled-job-runner';
import {
  StartRetrier,
  countStartGiveUp,
  startFailureLog,
  startRetryPolicy,
  stateOf,
} from './start-retry';
import type { StartFailure } from './start-retry';
import { TenantJobs } from './tenant-jobs';

// The token and the provider live in `job-runner.ts`, so the media worker does not import this file.
export { JOB_METRICS, jobMetricsProvider };

export type JobsState = RunnerState;

const meter = metrics.getMeter('personallife-api');
const runtimeErrors = meter.createCounter('personallife.jobs.runtime_errors', {
  description: 'Errors of the pg-boss runtime (start failures and background errors)',
});

/**
 * The job runner (finding A6, HITL decision 2026-10-17). pg-boss runs in the API process:
 * - on bootstrap it starts pg-boss, creates the queues, registers the workers, and writes the schedules;
 * - on shutdown it stops the workers and waits for the active jobs (drain), before Prisma disconnects;
 * - if pg-boss cannot start, the API continues without jobs (graceful degradation), with an error log and
 *   the metric `personallife.jobs.runtime_errors`. Finding P2-A3: after a transient error (a lost
 *   connection) it starts again with a backoff. At `JOBS_START_RETRY_LIMIT`, or after a permanent error,
 *   `personallife.jobs.start_exhausted` gives the alert. After the limit, it continues to start again at
 *   the longest delay (5 minutes), because the API serves traffic without its jobs. `/health/ready` reports
 *   the state but stays 200: one API machine must not lose all its traffic for a job problem.
 * Patch 1: it registers the scheduled tenant jobs only when `JOBS_ROLE` is `api` or `all`. The media jobs
 * belong to `MediaJobsService` (the worker).
 * Patch 2: with the same roles it also runs the event jobs of `EventJobs` (`auth.mail`), and it attaches its
 * pg-boss client to `EventJobs`, so that the API can send them.
 */
@Injectable()
export class JobsService implements OnApplicationBootstrap, OnModuleDestroy {
  private readonly logger = getLogger('jobs');
  private readonly runner: ScheduledJobRunner;
  private boss: PgBoss | undefined;
  private retrier: StartRetrier | undefined;
  private currentState: JobsState = 'stopped';

  constructor(
    @Inject(APP_CONFIG) private readonly config: AppConfig,
    private readonly tenantJobs: TenantJobs,
    private readonly clock: Clock,
    @Inject(JOB_METRICS) jobMetrics: JobMetrics,
    private readonly eventJobs: EventJobs,
    private readonly health: RunnerHealth,
  ) {
    this.runner = new ScheduledJobRunner(
      {
        retryLimit: config.JOBS_RETRY_LIMIT,
        retryDelaySeconds: config.JOBS_RETRY_DELAY_SECONDS,
        pollIntervalSeconds: config.JOBS_POLL_INTERVAL_SECONDS,
      },
      this.logger,
      jobMetrics,
      () => clock.now(),
    );
  }

  get state(): JobsState {
    return this.currentState;
  }

  async onApplicationBootstrap(): Promise<void> {
    if (!this.config.jobsEnabled) {
      this.setState('disabled');
      this.logger.info('job runner disabled (JOBS_ENABLED)');
      return;
    }
    this.setState('starting');
    const retrier: StartRetrier = new StartRetrier(
      startRetryPolicy(this.config, { untilStopped: true }),
      {
        start: (): Promise<void> => this.start(retrier),
        onFailure: (error, failure) => this.onStartFailure(error, failure),
        onOutcome: (outcome) => this.setState(stateOf(outcome)),
      },
    );
    this.retrier = retrier;
    // The first start runs now. A new start after a transient error runs on a timer, so the boot does not wait.
    await retrier.begin();
  }

  /** Runs before the global modules (Prisma) disconnect, so the active jobs can finish. */
  async onModuleDestroy(): Promise<void> {
    // Cancel a new start that is due, and wait for a start that runs now.
    await this.retrier?.stop();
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
    this.setState('stopped');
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

  /**
   * One start: pg-boss, the queues, the workers, and the schedules. A failure stops this client, so the
   * next start uses a new client. A start that ends after the shutdown began releases its client.
   */
  private async start(retrier: StartRetrier): Promise<void> {
    const boss = createBoss({
      connectionString: this.config.DATABASE_URL,
      applicationName: 'personallife-api-jobs',
      migrate: false,
      worker: true,
    });
    boss.on('error', (error: unknown) => this.onRuntimeError('background', error));
    try {
      await boss.start();
      const types = this.config.runsScheduledJobs ? SCHEDULED_JOB_TYPES : [];
      for (const type of types) await this.registerType(boss, type);
      const events = this.config.runsScheduledJobs ? this.eventJobs.definitions() : [];
      for (const definition of events) await this.registerEvent(boss, definition);
      if (retrier.isStopped) {
        await boss.stop({ graceful: false });
        return;
      }
      this.boss = boss;
      this.eventJobs.attach(boss);
      this.logger.info(
        { types, events: events.map((event) => event.type), role: this.config.JOBS_ROLE },
        'job runner started',
      );
    } catch (error) {
      await boss.stop({ graceful: false }).catch((stopError: unknown) => {
        this.onRuntimeError('stop', stopError);
      });
      throw error;
    }
  }

  /** Each failed start: a log and the metric `runtime_errors`. The end of the starts also gives the alert. */
  private onStartFailure(error: unknown, failure: StartFailure): void {
    runtimeErrors.add(1, { 'jobs.phase': 'start' });
    logRuntimeError(
      this.logger.child(startFailureLog(failure)),
      'job runner error',
      'start',
      error,
    );
    if (!failure.retry || failure.exhausted) {
      countStartGiveUp('jobs', failure.exhausted ? 'limit' : 'permanent');
      this.logger.error(
        { attempts: failure.attempt, exhausted: failure.exhausted, retry: failure.retry },
        failure.retry
          ? 'job runner start is at the retry limit: new starts continue every 5 minutes (alert)'
          : 'job runner start stopped: no new start (alert)',
      );
    }
  }

  /** The state for the jobs panel and, when this process runs the scheduled jobs, for `/health/ready`. */
  private setState(state: JobsState): void {
    this.currentState = state;
    if (this.config.runsScheduledJobs && state !== 'disabled') this.health.report('jobs', state);
  }

  /** A scheduled tenant job: the primary job lists the tenants, a child job runs one tenant. */
  private async registerType(boss: PgBoss, type: ScheduledJobType): Promise<void> {
    await this.runner.registerScheduled(boss, type, {
      cron: this.cronOf(type),
      listTargets: () => this.tenantJobs.handler(type).listTargets(),
      runTarget: (data) => this.tenantJobs.handler(type).run(data.tenantId, this.clock.now()),
    });
  }

  /** Patch 2: an event job of a feature module. The queue owner applies the retry options of this process. */
  private async registerEvent(boss: PgBoss, definition: EventJobDefinition): Promise<void> {
    await configureEventQueues(
      boss,
      definition.queues,
      definition.retry ?? this.runner.retryPolicy,
      definition.expireInSeconds,
    );
    await boss.work(definition.queues.queue, this.runner.workOptions(), (jobs) =>
      this.runner.settle(jobs, definition.type, 'event', (job) => definition.handle(job.data)),
    );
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
      case 'notices.purge':
        return this.config.JOBS_CRON_NOTICES_PURGE;
    }
  }

  private onRuntimeError(phase: 'start' | 'stop' | 'background', error: unknown): void {
    runtimeErrors.add(1, { 'jobs.phase': phase });
    logRuntimeError(this.logger, 'job runner error', phase, error);
  }
}
