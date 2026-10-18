import { Inject, Injectable } from '@nestjs/common';
import type { OnModuleDestroy } from '@nestjs/common';
import { APP_CONFIG } from '../config/app-config';
import type { AppConfig } from '../config/app-config';
import { createBoss } from '../jobs/boss';
import type { PgBoss } from '../jobs/boss';
import { MEDIA_PROCESS_QUEUES, mediaProcessJobKeys } from '../jobs/job-definitions';
import type { MediaProcessJobData } from '../jobs/job-definitions';
import { errorSummary } from '../jobs/job-errors';
import { ensureMediaProcessQueues } from '../jobs/media-queues';
import { getLogger } from '../telemetry/logger';

/** Sends `media.process` (section 15.3). The media worker owns the handler. */
export abstract class MediaProcessQueue {
  /**
   * Sends one job for the item, with `mediaProcessJobKeys(mediaId)` as the job id and the singleton key.
   * Returns true when the call inserted the job, false when the job of the item already exists.
   */
  abstract enqueue(data: MediaProcessJobData): Promise<boolean>;
}

/**
 * The pg-boss adapter. It opens a small send-only pg-boss client (no workers, no cron, no schema change) on
 * the first send, so it works also when the job runner of the API is disabled (`JOBS_ENABLED=false`).
 * If the start fails, the next send tries again.
 */
@Injectable()
export class PgBossMediaProcessQueue extends MediaProcessQueue implements OnModuleDestroy {
  private readonly logger = getLogger('exercise-media');
  private starting: Promise<PgBoss> | undefined;

  constructor(@Inject(APP_CONFIG) private readonly config: AppConfig) {
    super();
  }

  async enqueue(data: MediaProcessJobData): Promise<boolean> {
    const boss = await this.boss();
    const { id, singletonKey } = mediaProcessJobKeys(data.mediaId);
    // pg-boss inserts with ON CONFLICT DO NOTHING: a second send of the same id returns null.
    const jobId = await boss.send(MEDIA_PROCESS_QUEUES.queue, { ...data }, { id, singletonKey });
    return jobId !== null;
  }

  async onModuleDestroy(): Promise<void> {
    const starting = this.starting;
    this.starting = undefined;
    if (!starting) return;
    try {
      const boss = await starting;
      await boss.stop({ graceful: false });
    } catch (error) {
      this.logger.warn({ ...errorSummary(error) }, 'media queue client did not stop cleanly');
    }
  }

  private boss(): Promise<PgBoss> {
    this.starting ??= this.start().catch((error: unknown) => {
      this.starting = undefined;
      throw error;
    });
    return this.starting;
  }

  private async start(): Promise<PgBoss> {
    const boss = createBoss({
      connectionString: this.config.DATABASE_URL,
      applicationName: 'personallife-api-media-queue',
      migrate: false,
      worker: false,
      max: 2,
    });
    boss.on('error', (error: unknown) => {
      this.logger.error({ ...errorSummary(error) }, 'media queue client error');
    });
    try {
      await boss.start();
      await ensureMediaProcessQueues(boss, {
        retryLimit: this.config.JOBS_RETRY_LIMIT,
        retryDelaySeconds: this.config.JOBS_RETRY_DELAY_SECONDS,
      });
      return boss;
    } catch (error) {
      await boss.stop({ graceful: false }).catch((stopError: unknown) => {
        this.logger.warn({ ...errorSummary(stopError) }, 'media queue client did not stop cleanly');
      });
      throw error;
    }
  }
}
