import { PgBoss } from 'pg-boss';
import type { Queue } from 'pg-boss';
import type { JobType } from './job-definitions';
import { JOBS_SCHEMA, MEDIA_PROCESS_QUEUES, queueNames } from './job-definitions';
import { ensureMediaProcessQueues, mediaProcessExpireSeconds } from './media-queues';

export { PgBoss };

export interface BossOptions {
  connectionString: string;
  applicationName: string;
  /** `true` only for the deploy step (the migration role). The API never changes the pg-boss schema. */
  migrate: boolean;
  /** Maintenance and cron. `false` for the short-lived scripts. */
  worker: boolean;
  max?: number;
}

export function createBoss(options: BossOptions): PgBoss {
  return new PgBoss({
    connectionString: options.connectionString,
    schema: JOBS_SCHEMA,
    application_name: options.applicationName,
    max: options.max ?? 3,
    migrate: options.migrate,
    // The migration `jobs-runner_pgboss_schema` creates the schema with its grants.
    createSchema: false,
    supervise: options.worker,
    schedule: options.worker,
  });
}

export interface RetryPolicy {
  retryLimit: number;
  retryDelaySeconds: number;
}

/** The time that a job can stay active before pg-boss expires it (and retries it). */
const EXPIRE_SECONDS = 15 * 60;

/**
 * The queues of one job type, created or updated (idempotent):
 * - `<type>`: the primary job. Policy `exclusive`: one primary job queued or active at a time.
 * - `<type>.tenant`: the child jobs. Policy `exclusive` with the singleton key: one job for each key.
 * - `<type>.dlq`: the dead-letter queue of the two queues.
 */
export async function ensureQueues(boss: PgBoss, type: JobType, retry: RetryPolicy): Promise<void> {
  const names = queueNames(type);
  if (!(await boss.getQueue(names.deadLetter))) await boss.createQueue(names.deadLetter);
  const options: Omit<Queue, 'name' | 'policy'> = {
    retryLimit: retry.retryLimit,
    retryDelay: retry.retryDelaySeconds,
    retryBackoff: true,
    expireInSeconds: EXPIRE_SECONDS,
    deadLetter: names.deadLetter,
  };
  for (const name of [names.primary, names.tenant]) {
    if (await boss.getQueue(name)) {
      await boss.updateQueue(name, options);
    } else {
      await boss.createQueue(name, { ...options, policy: 'exclusive' });
    }
  }
}

/** The default retry policy of `media.process` when the install step creates the queue (no app config). */
export const DEFAULT_MEDIA_RETRY: RetryPolicy = { retryLimit: 3, retryDelaySeconds: 30 };

/**
 * Patch 1: the media worker owns the options of `media.process`. `ensureMediaProcessQueues` (shared with the
 * API sender) creates the queues when they do not exist (policy `exclusive`, singleton key
 * `media.process:<mediaId>`: one live job for each item). Then the worker applies its current retry options,
 * because a queue that the API or the install step created keeps the options of that moment.
 * pg-boss cannot change the policy of an existing queue; `updateQueue` changes only these options.
 * The expiry follows `MEDIA_PROCESS_TIMEOUT_SECONDS` (R-A9).
 */
export async function configureMediaProcessQueue(
  boss: PgBoss,
  retry: RetryPolicy,
  processTimeoutSeconds: number,
): Promise<void> {
  const expireInSeconds = mediaProcessExpireSeconds(processTimeoutSeconds);
  await ensureMediaProcessQueues(boss, retry, expireInSeconds);
  const { queue, deadLetter } = MEDIA_PROCESS_QUEUES;
  await boss.updateQueue(queue, {
    retryLimit: retry.retryLimit,
    retryDelay: retry.retryDelaySeconds,
    retryBackoff: true,
    expireInSeconds,
    deadLetter,
  });
}
