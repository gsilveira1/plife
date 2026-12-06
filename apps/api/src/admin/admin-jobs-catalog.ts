import type { AdminQueueKind } from '@personallife/contracts';
import type { AppConfig } from '../config/app-config';
import type { EventJobQueues, JobType } from '../jobs/job-definitions';
import {
  AUTH_MAIL_JOB,
  AUTH_MAIL_QUEUES,
  JOB_TYPES,
  MEDIA_PROCESS_JOB,
  MEDIA_PROCESS_QUEUES,
  NOTICES_MAIL_JOB,
  NOTICES_MAIL_QUEUES,
  queueNames,
} from '../jobs/job-definitions';

/** One queue of the API that the jobs panel shows (section 16.3). */
export interface CatalogQueue {
  name: string;
  kind: AdminQueueKind;
  jobType: string;
  /** The cron (UTC) of a PRIMARY queue. Null for the other kinds. */
  cron: string | null;
}

/**
 * The name of the configuration key with the cron of a scheduled type: `JOBS_CRON_` and the type in upper
 * case, with `_` for `.` and `-`. For example `media.sweep-pending` gives `JOBS_CRON_MEDIA_SWEEP_PENDING`.
 */
export function cronConfigKey(type: string): string {
  return `JOBS_CRON_${type.replace(/[.-]/g, '_').toUpperCase()}`;
}

/** The cron of `type` from the configuration, or null when the configuration has no such key. */
export function cronOf(config: AppConfig, type: string): string | null {
  const value = (config as unknown as Record<string, unknown>)[cronConfigKey(type)];
  return typeof value === 'string' ? value : null;
}

/** The event jobs (no cron, no fan-out) and their queues. */
const EVENT_JOBS: readonly { jobType: string; queues: EventJobQueues }[] = [
  { jobType: MEDIA_PROCESS_JOB, queues: MEDIA_PROCESS_QUEUES },
  { jobType: AUTH_MAIL_JOB, queues: AUTH_MAIL_QUEUES },
  { jobType: NOTICES_MAIL_JOB, queues: NOTICES_MAIL_QUEUES },
];

/**
 * All the queues of the API, from the job lists of `job-definitions.ts`. A new type in `JOB_TYPES` gives
 * three new queues here without a code change:
 * - PRIMARY `<type>` (with the cron of the configuration), TENANT `<type>.tenant`, DEAD_LETTER `<type>.dlq`;
 * - EVENT `media.process`, `auth.mail`, and `notices.mail`, each with its DEAD_LETTER queue.
 */
export function queueCatalog(config: AppConfig): CatalogQueue[] {
  const scheduled = (JOB_TYPES as readonly JobType[]).flatMap((type): CatalogQueue[] => {
    const names = queueNames(type);
    return [
      { name: names.primary, kind: 'PRIMARY', jobType: type, cron: cronOf(config, type) },
      { name: names.tenant, kind: 'TENANT', jobType: type, cron: null },
      { name: names.deadLetter, kind: 'DEAD_LETTER', jobType: type, cron: null },
    ];
  });
  const events = EVENT_JOBS.flatMap(({ jobType, queues }): CatalogQueue[] => [
    { name: queues.queue, kind: 'EVENT', jobType, cron: null },
    { name: queues.deadLetter, kind: 'DEAD_LETTER', jobType, cron: null },
  ]);
  return [...scheduled, ...events];
}
