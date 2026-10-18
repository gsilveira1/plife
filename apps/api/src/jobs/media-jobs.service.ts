import { Inject, Injectable, Optional } from '@nestjs/common';
import type { OnApplicationBootstrap, OnModuleDestroy } from '@nestjs/common';
import type { Job } from 'pg-boss';
import { Clock } from '../common/clock';
import { APP_CONFIG } from '../config/app-config';
import type { AppConfig } from '../config/app-config';
import { MediaPipeline } from '../media/processing/media-pipeline';
import { MediaProcessService } from '../media/processing/media-process.service';
import { MediaSweepsService } from '../media/processing/media-sweeps.service';
import { getLogger } from '../telemetry/logger';
import { PgBoss, configureMediaProcessQueue, createBoss, ensureQueues } from './boss';
import { sendPrimary } from './enqueue';
import { fanOut } from './fan-out';
import type { MediaJobType } from './job-definitions';
import {
  JOB_WINDOW,
  MEDIA_JOB_TYPES,
  MEDIA_PROCESS_JOB,
  parsePrimaryData,
  parseTenantData,
  queueNames,
  windowOf,
} from './job-definitions';
import { errorSummary } from './job-errors';
import { JOB_METRICS, runJob } from './job-runner';
import { countWorkerRuntimeError } from './worker-runtime-errors';
import type { WorkerRuntimePhase } from './worker-runtime-errors';
import type { JobKind, JobMetrics, JobSettlement, RunnableJobType } from './job-runner';

/** `true` in `dist/worker.js`: a start problem stops the process (fail loudly), instead of a degraded API. */
export const MEDIA_WORKER_STRICT = Symbol('MEDIA_WORKER_STRICT');

export type MediaJobsState = 'disabled' | 'starting' | 'running' | 'failed' | 'stopped';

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
 * In the worker process (`MEDIA_WORKER_STRICT`) a start problem throws, so the process exits with an error.
 * With `MEDIA_ENABLED=false` (patch 2) no process starts the media jobs, also not the strict worker.
 * In the API process (`JOBS_ROLE=all`) the API continues without the media jobs, with an error log and the
 * metric `personallife.media.worker.runtime_errors`.
 */
@Injectable()
export class MediaJobsService implements OnApplicationBootstrap, OnModuleDestroy {
  private readonly logger = getLogger('media.jobs');
  private boss: PgBoss | undefined;
  private currentState: MediaJobsState = 'stopped';

  constructor(
    @Inject(APP_CONFIG) private readonly config: AppConfig,
    private readonly clock: Clock,
    private readonly pipeline: MediaPipeline,
    private readonly processing: MediaProcessService,
    private readonly sweeps: MediaSweepsService,
    @Inject(JOB_METRICS) private readonly jobMetrics: JobMetrics,
    @Optional() @Inject(MEDIA_WORKER_STRICT) private readonly strict: boolean = false,
  ) {}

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
    this.currentState = 'starting';
    try {
      await this.start();
      this.currentState = 'running';
    } catch (error) {
      this.onRuntimeError('start', error);
      this.currentState = 'failed';
      await this.stopBoss(false);
      if (this.strict) throw error;
    }
  }

  async onModuleDestroy(): Promise<void> {
    if (!this.boss) return;
    await this.stopBoss(true);
    this.currentState = 'stopped';
    this.logger.info('media jobs stopped');
  }

  /** Sends the primary job of a media sweep now (operations and tests). */
  async trigger(type: MediaJobType, window?: string): Promise<string | null> {
    if (!this.boss || this.currentState !== 'running') {
      throw new Error(`The media jobs are not running (state: ${this.currentState})`);
    }
    return sendPrimary(this.boss, type, window);
  }

  private async start(): Promise<void> {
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
    const retry = {
      retryLimit: this.config.JOBS_RETRY_LIMIT,
      retryDelaySeconds: this.config.JOBS_RETRY_DELAY_SECONDS,
    };
    await configureMediaProcessQueue(boss, retry, this.config.MEDIA_PROCESS_TIMEOUT_SECONDS);
    await boss.work(
      MEDIA_PROCESS_JOB,
      { ...this.workOptions(), localConcurrency: this.config.MEDIA_WORKER_CONCURRENCY },
      (jobs) =>
        this.settle(jobs, MEDIA_PROCESS_JOB, 'event', (job) =>
          this.processing.handle(job.data, {
            retryCount: job.retryCount,
            retryLimit: this.config.JOBS_RETRY_LIMIT,
          }),
        ),
    );
    for (const type of MEDIA_JOB_TYPES) {
      const names = queueNames(type);
      await ensureQueues(boss, type, retry);
      await boss.work(names.primary, this.workOptions(), (jobs) =>
        this.settle(jobs, type, 'primary', (job) => this.runPrimary(boss, type, job.data)),
      );
      await boss.work(names.tenant, this.workOptions(), (jobs) =>
        this.settle(jobs, type, 'tenant', (job) => this.runTenant(boss, type, job.data)),
      );
      await boss.schedule(names.primary, this.cronOf(type), {}, { tz: 'UTC' });
    }
    this.logger.info(
      {
        queues: [MEDIA_PROCESS_JOB, ...MEDIA_JOB_TYPES],
        concurrency: this.config.MEDIA_WORKER_CONCURRENCY,
      },
      'media jobs started',
    );
  }

  private workOptions() {
    return {
      batchSize: 1,
      perJobResults: true,
      pollingIntervalSeconds: this.config.JOBS_POLL_INTERVAL_SECONDS,
    } as const;
  }

  private settle(
    jobs: Job<unknown>[],
    type: RunnableJobType,
    kind: JobKind,
    work: (job: Job<unknown>) => Promise<Record<string, unknown>>,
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
          work(job),
        ),
      ),
    );
  }

  /** The primary job: the owners with work, and one child job for each owner in the window. */
  private async runPrimary(
    boss: PgBoss,
    type: MediaJobType,
    data: unknown,
  ): Promise<Record<string, unknown>> {
    const parsed = parsePrimaryData(data);
    if (!parsed) throw new Error('The payload of the primary job is not valid');
    const now = this.clock.now();
    const window = parsed.window ?? windowOf(JOB_WINDOW[type], now);
    const targets = await this.sweeps.listTargets(type, now);
    const result = await fanOut(boss, type, targets, window);
    return { window, ...result };
  }

  private async runTenant(
    boss: PgBoss,
    type: MediaJobType,
    data: unknown,
  ): Promise<Record<string, unknown>> {
    const parsed = parseTenantData(data);
    if (!parsed) throw new Error('The payload of the tenant job is not valid');
    const counts = await this.sweeps.run(type, {
      target: parsed.tenantId,
      window: parsed.window,
      now: this.clock.now(),
      sender: boss,
    });
    return { tenantId: parsed.tenantId, window: parsed.window, ...counts };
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

  private onRuntimeError(phase: WorkerRuntimePhase, error: unknown): void {
    countWorkerRuntimeError(phase);
    // The start errors (ffmpeg, configuration, pg-boss) carry no personal data.
    const message = error instanceof Error ? error.message : String(error);
    this.logger.error({ phase, ...errorSummary(error), message }, 'media worker error');
  }
}
