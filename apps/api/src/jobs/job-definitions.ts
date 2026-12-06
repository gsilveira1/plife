import { createHash } from 'node:crypto';
import { isUuid } from '../common/uuid';

/** The schema of pg-boss. The migration `jobs-runner_pgboss_schema` creates it. */
export const JOBS_SCHEMA = 'pgboss';

/**
 * The scheduled tenant jobs of finding A6. The API process runs them (`JOBS_ROLE` `api` or `all`).
 * Patch 2 (S8): `registrations.purge` deletes the expired pending registrations (platform rows only).
 * Notices plan, step 3: `notices.purge` deletes the notices with no event in 90 days (one job for each tenant).
 */
export const SCHEDULED_JOB_TYPES = [
  'anamnesis.expire',
  'clients.anonymize',
  'idempotency.purge',
  'registrations.purge',
  'notices.purge',
] as const;
export type ScheduledJobType = (typeof SCHEDULED_JOB_TYPES)[number];

/**
 * Patch 1 (section 15.3): the media sweeps. The media worker runs them (`JOBS_ROLE` `worker` or `all`).
 * - `media.sweep-pending`: sends `media.process` for the PENDING items that no job processed, and for the
 *   stale PROCESSING items.
 * - `media.purge-raw`: deletes the raw originals `MEDIA_RAW_RETENTION_DAYS` after the processing.
 * - `media.purge-deleted`: deletes the public objects and the rows of the items that were soft-deleted
 *   `MEDIA_DELETED_RETENTION_DAYS` ago.
 */
export const MEDIA_JOB_TYPES = [
  'media.sweep-pending',
  'media.purge-raw',
  'media.purge-deleted',
] as const;
export type MediaJobType = (typeof MEDIA_JOB_TYPES)[number];

/** All the scheduled job types. Each type has one primary queue and one tenant queue. */
export const JOB_TYPES = [...SCHEDULED_JOB_TYPES, ...MEDIA_JOB_TYPES] as const;
export type JobType = (typeof JOB_TYPES)[number];

export function isMediaJobType(value: string): value is MediaJobType {
  return (MEDIA_JOB_TYPES as readonly string[]).includes(value);
}

/**
 * The length of the window of a job type. One child job runs for each target in each window.
 * Patch 2 (section 16.5): `quarter-hour` is a window of 15 minutes, for `media.sweep-pending`.
 */
export type WindowPeriod = 'quarter-hour' | 'hour' | 'day';

/** The length of a `quarter-hour` window, in minutes. */
export const QUARTER_HOUR_MINUTES = 15;

export const JOB_WINDOW: Record<JobType, WindowPeriod> = {
  'anamnesis.expire': 'hour',
  'clients.anonymize': 'day',
  'idempotency.purge': 'day',
  'registrations.purge': 'day',
  'notices.purge': 'day',
  'media.sweep-pending': 'quarter-hour',
  'media.purge-raw': 'day',
  'media.purge-deleted': 'day',
};

/** A target of a child job: a tenant id, or `null` for the platform rows (no tenant). */
export type JobTarget = string | null;

export interface QueueNames {
  primary: string;
  tenant: string;
  deadLetter: string;
}

export function queueNames(type: JobType): QueueNames {
  return { primary: type, tenant: `${type}.tenant`, deadLetter: `${type}.dlq` };
}

export function isJobType(value: string): value is JobType {
  return (JOB_TYPES as readonly string[]).includes(value);
}

/** A window label that an operator gives by hand: letters, digits, `.`, `_`, and `-`. */
export const WINDOW_PATTERN = /^[A-Za-z0-9._-]{1,64}$/;

const pad = (value: number): string => String(value).padStart(2, '0');

/**
 * The UTC window of `now`: `YYYYMMDDTHHMM` for a quarter-hour (`MM` is the start minute of the window:
 * 00, 15, 30, or 45), `YYYYMMDDTHH` for an hour, `YYYYMMDD` for a day.
 */
export function windowOf(period: WindowPeriod, now: Date): string {
  const day = `${now.getUTCFullYear()}${pad(now.getUTCMonth() + 1)}${pad(now.getUTCDate())}`;
  if (period === 'day') return day;
  const hour = `${day}T${pad(now.getUTCHours())}`;
  if (period === 'hour') return hour;
  const start = Math.floor(now.getUTCMinutes() / QUARTER_HOUR_MINUTES) * QUARTER_HOUR_MINUTES;
  return `${hour}${pad(start)}`;
}

/** The singleton key of a child job: `<type>:<tenantId>:<window>` (`platform` when there is no tenant). */
export function singletonKeyOf(type: JobType, target: JobTarget, window: string): string {
  return `${type}:${target ?? 'platform'}:${window}`;
}

/**
 * A deterministic UUID (version 5 layout over SHA-1) for a singleton key. pg-boss inserts a job with
 * `ON CONFLICT DO NOTHING`, so a second send of the same key in the same window is a no-op while
 * pg-boss keeps the first job (`deleteAfterSeconds`).
 */
export function jobIdOf(singletonKey: string): string {
  const hash = createHash('sha1').update(`personallife:jobs:${singletonKey}`).digest();
  hash[6] = ((hash[6] ?? 0) & 0x0f) | 0x50;
  hash[8] = ((hash[8] ?? 0) & 0x3f) | 0x80;
  const hex = hash.subarray(0, 16).toString('hex');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20, 32)}`;
}

/** The payload of a primary job. The cron sends `{}`. An operator can give a window to force a new run. */
export interface PrimaryJobData {
  window?: string;
}

/** The payload of a child job. */
export interface TenantJobData {
  tenantId: JobTarget;
  window: string;
}

/** Parses the payload of a primary job. Returns `null` when the payload is not valid. */
export function parsePrimaryData(data: unknown): PrimaryJobData | null {
  if (data === null || data === undefined) return {};
  if (typeof data !== 'object') return null;
  const window = (data as Record<string, unknown>)['window'];
  if (window === undefined) return {};
  return typeof window === 'string' && WINDOW_PATTERN.test(window) ? { window } : null;
}

/** Parses the payload of a child job. Returns `null` when the payload is not valid. */
export function parseTenantData(data: unknown): TenantJobData | null {
  if (data === null || typeof data !== 'object') return null;
  const record = data as Record<string, unknown>;
  const tenantId = record['tenantId'];
  const window = record['window'];
  if (typeof window !== 'string' || !WINDOW_PATTERN.test(window)) return null;
  if (tenantId === null) return { tenantId: null, window };
  return isUuid(tenantId) ? { tenantId, window } : null;
}

// ---------------------------------------------------------------------------
// Patch 1 (section 15.3): event jobs. The API sends one job for each item when a trainer or an admin
// confirms an upload. These jobs have no cron and no fan-out, so they are not in `JOB_TYPES`.
// ---------------------------------------------------------------------------

/** The job that processes one exercise media item (sharp + ffmpeg). The media worker owns the handler. */
export const MEDIA_PROCESS_JOB = 'media.process';

export interface MediaProcessQueues {
  queue: string;
  deadLetter: string;
}

export const MEDIA_PROCESS_QUEUES: MediaProcessQueues = {
  queue: MEDIA_PROCESS_JOB,
  deadLetter: `${MEDIA_PROCESS_JOB}.dlq`,
};

/**
 * The payload of `media.process`. `tenantId` is the owner of the item (`null` = platform media). The worker
 * needs it before it reads the row: RLS shows a tenant row only inside its tenant context, and the
 * platform rows are written through the admin connection.
 */
export interface MediaProcessJobData {
  mediaId: string;
  tenantId: JobTarget;
}

/** The singleton key of `media.process`: one job for each item. A second confirm of the item inserts nothing. */
export function mediaProcessSingletonKey(mediaId: string): string {
  return `${MEDIA_PROCESS_JOB}:${mediaId}`;
}

/** The job id and the singleton key to send `media.process` for one item (atomic claim, CLAUDE.md 1.D). */
export function mediaProcessJobKeys(mediaId: string): { id: string; singletonKey: string } {
  const singletonKey = mediaProcessSingletonKey(mediaId);
  return { id: jobIdOf(singletonKey), singletonKey };
}

/**
 * The job keys of a send of `media.process` by the sweep `media.sweep-pending`. The singleton key is the key
 * of `mediaProcessJobKeys`, so the queue (policy `exclusive`) refuses a second live job for the item. The job
 * id comes from the sweep window: a later window can send the item again after its first job ended
 * (pg-boss keeps an ended job, and an insert with the same id does nothing).
 */
export function mediaSweepJobKeys(
  mediaId: string,
  window: string,
): { id: string; singletonKey: string } {
  const singletonKey = mediaProcessSingletonKey(mediaId);
  return { id: jobIdOf(`${singletonKey}:${window}`), singletonKey };
}

/** Parses the payload of `media.process`. Returns `null` when the payload is not valid. */
export function parseMediaProcessData(data: unknown): MediaProcessJobData | null {
  if (data === null || typeof data !== 'object') return null;
  const record = data as Record<string, unknown>;
  const mediaId = record['mediaId'];
  const tenantId = record['tenantId'];
  if (!isUuid(mediaId)) return null;
  if (tenantId === null) return { mediaId, tenantId: null };
  return isUuid(tenantId) ? { mediaId, tenantId } : null;
}

// ---------------------------------------------------------------------------
// Patch 2 (review S8, section 16.4): the auth e-mails. The API sends one job for each e-mail, and the job
// runs in the API process (`JOBS_ROLE` `api` or `all`). The payload holds ids only: the job reads the
// address from the database, and it makes the token itself, so that no token or address is in pgboss.job.
// ---------------------------------------------------------------------------

export const AUTH_MAIL_JOB = 'auth.mail';

/** The queues of an event job (no cron, no fan-out): the same shape as the queues of `media.process`. */
export type EventJobQueues = MediaProcessQueues;

export const AUTH_MAIL_QUEUES: EventJobQueues = {
  queue: AUTH_MAIL_JOB,
  deadLetter: `${AUTH_MAIL_JOB}.dlq`,
};

/**
 * PASSWORD_RESET: `subjectId` is a user id. The job makes a reset token and sends the reset link.
 * REGISTER_CONFIRM: `subjectId` is a pending registration id. The job writes the token hash and sends the
 * confirmation link. REGISTER_NOTICE: `subjectId` is a user id. Somebody tried to register the e-mail of
 * the user; the e-mail tells the user and gives the reset link of the PWA.
 */
export const AUTH_MAIL_KINDS = ['PASSWORD_RESET', 'REGISTER_CONFIRM', 'REGISTER_NOTICE'] as const;
export type AuthMailKind = (typeof AUTH_MAIL_KINDS)[number];

export interface AuthMailJobData {
  kind: AuthMailKind;
  subjectId: string;
}

/**
 * The window of `auth.mail`: at most one e-mail of each kind for each subject in 15 minutes. The label is
 * `YYYYMMDDTHHMM` of the start of the window (UTC), the same as the `quarter-hour` window of the jobs.
 */
export const AUTH_MAIL_WINDOW: WindowPeriod = 'quarter-hour';

/**
 * The job id and the singleton key of one auth e-mail. The same kind for the same subject in the same window
 * inserts nothing (atomic claim, CLAUDE.md 1.D). Thus, a burst of requests sends one e-mail.
 */
export function authMailJobKeys(
  data: AuthMailJobData,
  now: Date,
): { id: string; singletonKey: string } {
  const singletonKey = `${AUTH_MAIL_JOB}:${data.kind}:${data.subjectId}:${windowOf(AUTH_MAIL_WINDOW, now)}`;
  return { id: jobIdOf(singletonKey), singletonKey };
}

/** Parses the payload of `auth.mail`. Returns `null` when the payload is not valid. */
export function parseAuthMailData(data: unknown): AuthMailJobData | null {
  if (data === null || typeof data !== 'object') return null;
  const record = data as Record<string, unknown>;
  const kind = record['kind'];
  const subjectId = record['subjectId'];
  if (typeof kind !== 'string' || !(AUTH_MAIL_KINDS as readonly string[]).includes(kind))
    return null;
  if (!isUuid(subjectId)) return null;
  return { kind: kind as AuthMailKind, subjectId };
}

// ---------------------------------------------------------------------------
// Notices plan, step 6: the urgent notice e-mail. One job for each new notice of an e-mail type, with a
// start delay. The job runs in the API process. The rules and the payload are in `notices/notice-mail.rules.ts`.
// ---------------------------------------------------------------------------

export const NOTICES_MAIL_JOB = 'notices.mail';

export const NOTICES_MAIL_QUEUES: EventJobQueues = {
  queue: NOTICES_MAIL_JOB,
  deadLetter: `${NOTICES_MAIL_JOB}.dlq`,
};
