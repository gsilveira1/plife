import { PgBoss } from 'pg-boss';
import type { Queue } from 'pg-boss';
import type { JobType } from './job-definitions';
import { JOBS_SCHEMA, queueNames } from './job-definitions';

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
