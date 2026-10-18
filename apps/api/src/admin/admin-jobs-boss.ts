import { Inject, Injectable } from '@nestjs/common';
import type { OnModuleDestroy } from '@nestjs/common';
import { metrics } from '@opentelemetry/api';
import { APP_CONFIG } from '../config/app-config';
import type { AppConfig } from '../config/app-config';
import { createBoss } from '../jobs/boss';
import type { PgBoss } from '../jobs/boss';
import { sendPrimary } from '../jobs/enqueue';
import type { JobType } from '../jobs/job-definitions';
import { ConflictError } from '../common/errors/domain-error';
import { errorCodes, errorSummary } from '../jobs/job-errors';
import { getLogger } from '../telemetry/logger';

const clientErrors = metrics
  .getMeter('personallife-api')
  .createCounter('personallife.admin.jobs.client_errors', {
    description: 'Errors of the producer-only pg-boss client of the jobs panel',
  });

/**
 * The number of changed jobs in a pg-boss command answer (`{ jobs, requested, affected }`). The type of
 * pg-boss 12 (`CommandResponse`) declares no member, so the value is checked here. An answer without the
 * count is an error, not a silent zero.
 */
export function affectedOf(response: unknown): number {
  const affected = (response as { affected?: unknown } | null)?.affected;
  if (typeof affected !== 'number' || !Number.isInteger(affected) || affected < 0) {
    throw new Error('The pg-boss command answer has no affected count');
  }
  return affected;
}

/** PostgreSQL `unique_violation`. */
const UNIQUE_VIOLATION = '23505';

/**
 * A pg-boss command that breaks a unique index of the job table (for example `job_i6` of the policy
 * `exclusive`: a retry of a failed job while a live job has the same singleton key) is a state conflict
 * (409), not a server error. Returns null for any other error.
 */
export function commandConflict(error: unknown): ConflictError | null {
  if (!errorCodes(error).includes(UNIQUE_VIOLATION)) return null;
  return new ConflictError(
    'Another live job of the queue has the same singleton key: wait for its end',
    'JOB_STATE_CONFLICT',
  );
}

/** Runs a pg-boss command and maps a unique violation to 409 `JOB_STATE_CONFLICT`. */
async function mapConflict<T>(command: () => Promise<T>): Promise<T> {
  try {
    return await command();
  } catch (error) {
    throw commandConflict(error) ?? error;
  }
}

/** The pg-boss commands of the jobs panel. The service depends on this interface, so tests can fake it. */
export interface AdminJobCommands {
  queueExists(queue: string): Promise<boolean>;
  /** Returns the number of jobs that pg-boss changed (0 or 1). */
  retry(queue: string, id: string): Promise<number>;
  /** Returns the number of jobs that pg-boss changed (0 or 1). */
  cancel(queue: string, id: string): Promise<number>;
  /**
   * Sends the primary job of `type` with the job id `id` (`sendPrimary` of `jobs/enqueue.ts`). Returns
   * `id`, or null when pg-boss inserted nothing (a job with the same policy key exists).
   */
  sendPrimary(type: JobType, window: string | undefined, id: string): Promise<string | null>;
}

/**
 * The producer-only pg-boss client of the jobs panel (on the pattern of `media-job-sender.ts`): no workers,
 * no maintenance, no cron (`worker: false`), and it never changes the schema or the queues. It starts on
 * the first action and stops with the module. When the job runner is off (`JOBS_ENABLED=false`),
 * `enabled` is false and the service answers 503 `JOBS_DISABLED` before it asks for the client.
 */
@Injectable()
export class AdminJobsBoss implements OnModuleDestroy {
  private readonly logger = getLogger('admin.jobs');
  private starting: Promise<PgBoss> | undefined;

  constructor(@Inject(APP_CONFIG) private readonly config: AppConfig) {}

  get enabled(): boolean {
    return this.config.jobsEnabled;
  }

  async commands(): Promise<AdminJobCommands> {
    const boss = await this.client();
    return {
      async queueExists(queue) {
        return Boolean(await boss.getQueue(queue));
      },
      async retry(queue, id) {
        return affectedOf(await mapConflict(() => boss.retry(queue, id)));
      },
      async cancel(queue, id) {
        return affectedOf(await mapConflict(() => boss.cancel(queue, id)));
      },
      async sendPrimary(type, window, id) {
        return sendPrimary(boss, type, window, id);
      },
    };
  }

  async onModuleDestroy(): Promise<void> {
    const starting = this.starting;
    if (!starting) return;
    this.starting = undefined;
    try {
      const boss = await starting;
      await boss.stop({ graceful: false });
    } catch (error) {
      this.onError('stop', error);
    }
  }

  private client(): Promise<PgBoss> {
    if (!this.starting) {
      const boss = createBoss({
        connectionString: this.config.DATABASE_URL,
        applicationName: 'personallife-api-admin-jobs',
        migrate: false,
        worker: false,
        max: 1,
      });
      // Without a listener, Node treats an error of an idle connection as an uncaught exception.
      boss.on('error', (error: unknown) => this.onError('background', error));
      this.starting = boss.start().catch((error: unknown) => {
        this.onError('start', error);
        // The next action tries a new start.
        this.starting = undefined;
        throw error;
      });
    }
    return this.starting;
  }

  private onError(phase: 'start' | 'stop' | 'background', error: unknown): void {
    clientErrors.add(1, { 'jobs.phase': phase });
    this.logger.error({ phase, ...errorSummary(error) }, 'jobs panel pg-boss client error');
  }
}
