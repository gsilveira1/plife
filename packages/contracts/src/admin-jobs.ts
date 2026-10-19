import { z } from 'zod';
import { CursorQuery, isoDateTime, page, uuid } from './common.js';

/**
 * Patch 2 (architecture v1.4, section 16.3): the pg-boss panel of the admin console.
 * Only `PLATFORM_ADMIN` has the permissions `platform:jobs:read` and `platform:jobs:manage`. The platform
 * guard already refuses a platform user without MFA. Each action writes an audit row with the reason.
 */

/** The job states of pg-boss 12. */
export const AdminJobState = z.enum([
  'created',
  'retry',
  'active',
  'completed',
  'cancelled',
  'failed',
]);
export type AdminJobState = z.infer<typeof AdminJobState>;

/**
 * PRIMARY: the queue of a cron (`<type>`). TENANT: the child jobs of a primary job (`<type>.tenant`).
 * DEAD_LETTER: the failed jobs after the retries (`<type>.dlq`). EVENT: a job without a cron, for
 * example `media.process` or `auth.mail`.
 */
export const AdminQueueKind = z.enum(['PRIMARY', 'TENANT', 'DEAD_LETTER', 'EVENT']);
export type AdminQueueKind = z.infer<typeof AdminQueueKind>;

/** A queue name of the API: lowercase letters, digits, `.`, `_`, and `-`. */
export const AdminQueueName = z.string().regex(/^[a-z][a-z0-9._-]{0,99}$/);

/** A window label that an operator gives by hand (the same rule as `WINDOW_PATTERN` of the API). */
export const AdminJobWindow = z.string().regex(/^[A-Za-z0-9._-]{1,64}$/);

/** The number of jobs in each state. */
export const AdminJobCounts = z.object({
  created: z.number().int().min(0),
  retry: z.number().int().min(0),
  active: z.number().int().min(0),
  completed: z.number().int().min(0),
  cancelled: z.number().int().min(0),
  failed: z.number().int().min(0),
});
export type AdminJobCounts = z.infer<typeof AdminJobCounts>;

export const AdminQueueSummary = z.object({
  name: AdminQueueName,
  kind: AdminQueueKind,
  /** The job type of the queue, for example `anamnesis.expire` for `anamnesis.expire.tenant`. */
  jobType: z.string(),
  counts: AdminJobCounts,
  /** The cron (UTC) of a PRIMARY queue. Null for the other kinds. */
  cron: z.string().nullable(),
  lastCompletedAt: isoDateTime.nullable(),
  lastFailedAt: isoDateTime.nullable(),
});
export type AdminQueueSummary = z.infer<typeof AdminQueueSummary>;

/** `GET /v1/admin/jobs/overview`. */
export const AdminJobsOverview = z.object({
  queues: z.array(AdminQueueSummary),
  /** The state of the job runner of the API process that answers. The media worker is a different process. */
  runnerState: z.enum(['disabled', 'starting', 'running', 'failed', 'stopped']),
  generatedAt: isoDateTime,
});
export type AdminJobsOverview = z.infer<typeof AdminJobsOverview>;

/** `GET /v1/admin/jobs`: newest first. */
export const ListAdminJobsQuery = CursorQuery.extend({
  queue: AdminQueueName.optional(),
  state: AdminJobState.optional(),
  /** The `tenantId` of the payload of the job. */
  tenantId: uuid.optional(),
  from: isoDateTime.optional(),
  to: isoDateTime.optional(),
});
export type ListAdminJobsQuery = z.infer<typeof ListAdminJobsQuery>;

export const AdminJob = z.object({
  id: uuid,
  queue: AdminQueueName,
  state: AdminJobState,
  singletonKey: z.string().nullable(),
  /** The `tenantId` of the payload. Null for a platform job or a payload without a tenant. */
  tenantId: uuid.nullable(),
  retryCount: z.number().int().min(0),
  retryLimit: z.number().int().min(0),
  createdOn: isoDateTime,
  startedOn: isoDateTime.nullable(),
  completedOn: isoDateTime.nullable(),
});
export type AdminJob = z.infer<typeof AdminJob>;

export const AdminJobPage = page(AdminJob);
export type AdminJobPage = z.infer<typeof AdminJobPage>;

/**
 * The API replaces the value of each key that matches this pattern with `"[REDACTED]"`, at all depths,
 * before it sends `data` or `output`. Job payloads must contain ids only, but this rule is a second barrier.
 */
export const ADMIN_JOB_REDACTED_KEY =
  /token|secret|password|passwd|e-?mail|pin|hash|cookie|authorization/i;

/** The API cuts `data` and `output` above this size (serialized JSON, in bytes) and sets `truncated`. */
export const ADMIN_JOB_PAYLOAD_MAX_BYTES = 8192;

/** `GET /v1/admin/jobs/:queue/:id`. */
export const AdminJobDetail = AdminJob.extend({
  data: z.unknown(),
  output: z.unknown(),
  /** True when the API removed at least one value with `ADMIN_JOB_REDACTED_KEY`. */
  redacted: z.boolean(),
  /** True when `data` or `output` is larger than `ADMIN_JOB_PAYLOAD_MAX_BYTES`. */
  truncated: z.boolean(),
});
export type AdminJobDetail = z.infer<typeof AdminJobDetail>;

/** The body of `POST /v1/admin/jobs/:queue/:id/retry` and `POST /v1/admin/jobs/:queue/:id/cancel`. */
export const AdminJobActionRequest = z.object({ reason: z.string().trim().min(10).max(500) });
export type AdminJobActionRequest = z.infer<typeof AdminJobActionRequest>;

/**
 * `POST /v1/admin/jobs/run`: sends the primary job of a scheduled type out of its cron. Without `window`,
 * the job uses the current window, and the singleton keys skip the tenants that already ran in it.
 * A new `window` label forces a new run for each tenant. The jobs are idempotent (CLAUDE.md 1.D).
 */
export const RunPrimaryJobRequest = z.object({
  jobType: z.string().regex(/^[a-z][a-z0-9-]*(\.[a-z0-9-]+)+$/),
  window: AdminJobWindow.optional(),
  reason: z.string().trim().min(10).max(500),
});
export type RunPrimaryJobRequest = z.infer<typeof RunPrimaryJobRequest>;

export const RunPrimaryJobResponse = z.object({
  /** Null when pg-boss did not insert the job (a job with the same singleton key exists). */
  jobId: uuid.nullable(),
  queue: AdminQueueName,
  auditId: uuid,
});
export type RunPrimaryJobResponse = z.infer<typeof RunPrimaryJobResponse>;

/** The body of a retry or a cancel answer. */
export const AdminJobActionResponse = z.object({
  job: AdminJob,
  auditId: uuid,
});
export type AdminJobActionResponse = z.infer<typeof AdminJobActionResponse>;
