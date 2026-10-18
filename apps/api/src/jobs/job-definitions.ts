import { createHash } from 'node:crypto';

/** The schema of pg-boss. The migration `jobs-runner_pgboss_schema` creates it. */
export const JOBS_SCHEMA = 'pgboss';

/** The scheduled job types (finding A6). Each type has one primary queue and one tenant queue. */
export const JOB_TYPES = ['anamnesis.expire', 'clients.anonymize', 'idempotency.purge'] as const;
export type JobType = (typeof JOB_TYPES)[number];

/** The length of the window of a job type. One child job runs for each target in each window. */
export type WindowPeriod = 'hour' | 'day';

export const JOB_WINDOW: Record<JobType, WindowPeriod> = {
  'anamnesis.expire': 'hour',
  'clients.anonymize': 'day',
  'idempotency.purge': 'day',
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

/** The UTC window of `now`: `YYYYMMDDTHH` for an hour, `YYYYMMDD` for a day. */
export function windowOf(period: WindowPeriod, now: Date): string {
  const day = `${now.getUTCFullYear()}${pad(now.getUTCMonth() + 1)}${pad(now.getUTCDate())}`;
  return period === 'hour' ? `${day}T${pad(now.getUTCHours())}` : day;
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

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Parses the payload of a child job. Returns `null` when the payload is not valid. */
export function parseTenantData(data: unknown): TenantJobData | null {
  if (data === null || typeof data !== 'object') return null;
  const record = data as Record<string, unknown>;
  const tenantId = record['tenantId'];
  const window = record['window'];
  if (typeof window !== 'string' || !WINDOW_PATTERN.test(window)) return null;
  if (tenantId === null) return { tenantId: null, window };
  return typeof tenantId === 'string' && UUID.test(tenantId) ? { tenantId, window } : null;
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

/** Parses the payload of `media.process`. Returns `null` when the payload is not valid. */
export function parseMediaProcessData(data: unknown): MediaProcessJobData | null {
  if (data === null || typeof data !== 'object') return null;
  const record = data as Record<string, unknown>;
  const mediaId = record['mediaId'];
  const tenantId = record['tenantId'];
  if (typeof mediaId !== 'string' || !UUID.test(mediaId)) return null;
  if (tenantId === null) return { mediaId, tenantId: null };
  return typeof tenantId === 'string' && UUID.test(tenantId) ? { mediaId, tenantId } : null;
}
