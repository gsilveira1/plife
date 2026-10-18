import { Inject, Injectable, Optional } from '@nestjs/common';
import type { OnApplicationBootstrap, OnModuleDestroy } from '@nestjs/common';
import { Clock } from '../common/clock';
import { RunnerHealth } from '../common/health/runner-health';
import type { RunnerState } from '../common/health/runner-health';
import { APP_CONFIG } from '../config/app-config';
import type { AppConfig } from '../config/app-config';
import { MediaPipeline } from '../media/processing/media-pipeline';
import { MediaProcessService } from '../media/processing/media-process.service';
import { MediaSweepsService } from '../media/processing/media-sweeps.service';
import { getLogger } from '../telemetry/logger';
import { PgBoss, configureMediaProcessQueue, createBoss } from './boss';
import { sendPrimary } from './enqueue';
import type { MediaJobType } from './job-definitions';
import { MEDIA_JOB_TYPES, MEDIA_PROCESS_JOB } from './job-definitions';
import { JOB_METRICS } from './job-runner';
import type { JobMetrics } from './job-runner';
import { ScheduledJobRunner, logRuntimeError } from './scheduled-job-runner';
import { StartRetrier, countStartGiveUp, startFailureLog, stateOf } from './start-retry';
import type { StartFailure } from './start-retry';
import { countWorkerRuntimeError } from './worker-runtime-errors';
import type { WorkerRuntimePhase } from './worker-runtime-errors';

/** `true` in `dist/worker.js`: a start problem stops the process (fail loudly), instead of a degraded API. */
export const MEDIA_WORKER_STRICT = Symbol('MEDIA_WORKER_STRICT');

export type MediaJobsState = RunnerState;

/** The release of the active claims runs this time before the shutdown deadline of pg-boss (R-A4). */
const RELEASE_LEAD_MS = 2000;

/**
 * The delay from the start of a graceful stop to the release of the active claims: before the deadline,
 * when pg-boss fails the active jobs (`failWip`). Half of the time-out when the time-out is short.
 */
export function releaseDelayMs(timeoutMs: number): number {
  return Math.max(0, timeoutMs - Math.min(RELEASE_LEAD_MS, timeoutMs / 2));
}

/**
 * The media worker runner (patch 1, section 15.3). It runs when `JOBS_ROLE` is `worker` or `all`:
 * - it checks the ffmpeg binary and the admin connection, then starts pg-boss;
 * - it subscribes to `media.process` (heavy work: sharp and ffmpeg) with `MEDIA_WORKER_CONCURRENCY`;
 * - it registers the media sweeps (primary job, one child job for each owner, cron);
 * - on shutdown it stops the workers and waits for the active jobs (drain). Shortly before the deadline it
 *   gives the items of the jobs that still run back to PENDING (R-A4), so their retries claim them at once.
 * Finding P2-A3: a transient start error (a lost connection) gives new starts with a backoff, until
 * `JOBS_START_RETRY_LIMIT`. In the worker process (`MEDIA_WORKER_STRICT`) a permanent start problem, or the
 * end of the new starts, throws, so the process exits with an error.
 * With `MEDIA_ENABLED=false` (patch 2) no process starts the media jobs, also not the strict worker.
 * In the API process (`JOBS_ROLE=all`) the API continues without the media jobs, with an error log and the
 * metric `personallife.media.worker.runtime_errors`.
 */
@Injectable()
export class MediaJobsService implements OnApplicationBootstrap, OnModuleDestroy {
  private readonly logger = getLogger('media.jobs');
  private readonly runner: ScheduledJobRunner;
  private boss: PgBoss | undefined;
  private retrier: StartRetrier | undefined;
  private lastStartError: unknown;
  private currentState: MediaJobsState = 'stopped';

  constructor(
    @Inject(APP_CONFIG) private readonly config: AppConfig,
    private readonly clock: Clock,
    private readonly pipeline: MediaPipeline,
    private readonly processing: MediaProcessService,
    private readonly sweeps: MediaSweepsService,
    @Inject(JOB_METRICS) jobMetrics: JobMetrics,
    private readonly health: RunnerHealth,
    @Optional() @Inject(MEDIA_WORKER_STRICT) private readonly strict: boolean = false,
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

  get state(): MediaJobsState {
    return this.currentState;
  }

  async onApplicationBootstrap(): Promise<void> {
    // Patch 2: preview apps have no S3 and no ffmpeg. The worker process stays up and idle (no restart loop).
    if (!this.config.MEDIA_ENABLED) {
      this.currentState = 'disabled';
      this.logger.info(
        { role: this.config.JOBS_ROLE },
        'media jobs disabled (MEDIA_ENABLED=false)',
      );
      return;
    }
    if (!this.config.runsMediaJobs) {
      this.currentState = 'disabled';
      this.logger.info({ role: this.config.JOBS_ROLE }, 'media jobs disabled (JOBS_ROLE)');
      return;
    }
    if (!this.config.jobsEnabled) {
      if (this.strict) throw new Error('The media worker needs JOBS_ENABLED=true');
      this.currentState = 'disabled';
      this.logger.info('media jobs disabled (JOBS_ENABLED)');
      return;
    }
    this.setState('starting');
    const retrier: StartRetrier = new StartRetrier(
      {
        retryLimit: this.config.JOBS_START_RETRY_LIMIT,
        retryDelaySeconds: this.config.JOBS_START_RETRY_DELAY_SECONDS,
      },
      {
        start: (): Promise<void> => this.start(retrier),
        onFailure: (error, failure) => this.onStartFailure(error, failure),
        onOutcome: (outcome) => this.setState(stateOf(outcome)),
      },
    );
    this.retrier = retrier;
    const first = await retrier.begin();
    // Finding P2-A3: the worker process serves no traffic, so it waits for the new starts. After the last
    // start it throws, the process exits with code 1, and the restart policy of the platform restarts it.
    if (this.strict && first !== 'running' && (await retrier.settled) !== 'running') {
      throw this.lastStartError;
    }
  }

  async onModuleDestroy(): Promise<void> {
    await this.retrier?.stop();
    if (!this.boss) return;
    await this.stopBoss(true);
    this.setState('stopped');
    this.logger.info('media jobs stopped');
  }

  /** Sends the primary job of a media sweep now (operations and tests). */
  async trigger(type: MediaJobType, window?: string): Promise<string | null> {
    if (!this.boss || this.currentState !== 'running') {
      throw new Error(`The media jobs are not running (state: ${this.currentState})`);
    }
    return sendPrimary(this.boss, type, window);
  }

  /** One start. A failure stops this client, so the next start uses a new client. */
  private async start(retrier: StartRetrier): Promise<void> {
    try {
      await this.startOnce();
    } catch (error) {
      await this.stopBoss(false);
      throw error;
    }
    // The shutdown began during the start: release the client.
    if (retrier.isStopped) await this.stopBoss(false);
  }

  private async startOnce(): Promise<void> {
    if (!this.config.DATABASE_URL_ADMIN) {
      throw new Error('The media worker needs DATABASE_URL_ADMIN (platform items and sweeps)');
    }
    const ffmpeg = await this.pipeline.init();
    this.logger.info({ source: ffmpeg.source, version: ffmpeg.version }, 'ffmpeg ready');
    const boss = createBoss({
      connectionString: this.config.DATABASE_URL,
      applicationName: 'personallife-media-worker',
      migrate: false,
      worker: true,
    });
    boss.on('error', (error: unknown) => this.onRuntimeError('background', error));
    this.boss = boss;
    await boss.start();
    await configureMediaProcessQueue(
      boss,
      this.runner.retryPolicy,
      this.config.MEDIA_PROCESS_TIMEOUT_SECONDS,
    );
    await boss.work(
      MEDIA_PROCESS_JOB,
      { ...this.runner.workOptions(), localConcurrency: this.config.MEDIA_WORKER_CONCURRENCY },
      (jobs) =>
        this.runner.settle(jobs, MEDIA_PROCESS_JOB, 'event', (job) =>
          this.processing.handle(job.data, {
            retryCount: job.retryCount,
            retryLimit: this.config.JOBS_RETRY_LIMIT,
          }),
        ),
    );
    for (const type of MEDIA_JOB_TYPES) {
      // The primary job: the owners with work. A child job: the sweep of one owner.
      await this.runner.registerScheduled(boss, type, {
        cron: this.cronOf(type),
        listTargets: (now) => this.sweeps.listTargets(type, now),
        runTarget: (data) =>
          this.sweeps.run(type, {
            target: data.tenantId,
            window: data.window,
            now: this.clock.now(),
            sender: boss,
          }),
      });
    }
    this.logger.info(
      {
        queues: [MEDIA_PROCESS_JOB, ...MEDIA_JOB_TYPES],
        concurrency: this.config.MEDIA_WORKER_CONCURRENCY,
      },
      'media jobs started',
    );
  }

  private cronOf(type: MediaJobType): string {
    switch (type) {
      case 'media.sweep-pending':
        return this.config.JOBS_CRON_MEDIA_SWEEP_PENDING;
      case 'media.purge-raw':
        return this.config.JOBS_CRON_MEDIA_PURGE_RAW;
      case 'media.purge-deleted':
        return this.config.JOBS_CRON_MEDIA_PURGE_DELETED;
    }
  }

  private async stopBoss(graceful: boolean): Promise<void> {
    const boss = this.boss;
    if (!boss) return;
    this.boss = undefined;
    const timeoutMs = this.config.JOBS_SHUTDOWN_TIMEOUT_SECONDS * 1000;
    let release: Promise<void> | undefined;
    const timer = graceful
      ? setTimeout(() => {
          release = this.releaseClaims();
        }, releaseDelayMs(timeoutMs))
      : undefined;
    try {
      await boss.stop({ graceful, timeout: timeoutMs });
    } catch (error) {
      this.onRuntimeError('stop', error);
    } finally {
      clearTimeout(timer);
      await release;
    }
  }

  /** R-A4: PROCESSING to PENDING for the jobs that still run. A failure is logged and counted. */
  private async releaseClaims(): Promise<void> {
    try {
      const result = await this.processing.releaseActive();
      for (let i = 0; i < result.failed; i += 1) countWorkerRuntimeError('release');
      if (result.released > 0 || result.failed > 0) {
        this.logger.warn(result, 'media claims of the active jobs released at shutdown');
      }
    } catch (error) {
      this.onRuntimeError('release', error);
    }
  }

  private onStartFailure(error: unknown, failure: StartFailure): void {
    this.lastStartError = error;
    countWorkerRuntimeError('start');
    logRuntimeError(
      this.logger.child(startFailureLog(failure)),
      'media worker error',
      'start',
      error,
    );
    if (!failure.retry) {
      countStartGiveUp('media', failure.exhausted ? 'limit' : 'permanent');
      this.logger.error(
        { attempts: failure.attempt, exhausted: failure.exhausted },
        'media jobs start stopped: no new start (alert)',
      );
    }
  }

  /** The state, also for `/health/ready` when this process runs the media jobs (`JOBS_ROLE=all`). */
  private setState(state: MediaJobsState): void {
    this.currentState = state;
    if (state !== 'disabled') this.health.report('mediaJobs', state);
  }

  private onRuntimeError(phase: WorkerRuntimePhase, error: unknown): void {
    countWorkerRuntimeError(phase);
    logRuntimeError(this.logger, 'media worker error', phase, error);
  }
}
