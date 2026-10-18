import { Injectable } from '@nestjs/common';
import { metrics } from '@opentelemetry/api';
import type {
  AdminJob,
  AdminJobCounts,
  AdminJobState,
  ListAdminJobsQuery,
} from '@personallife/contracts';
import { DomainError, ValidationError } from '../common/errors/domain-error';
import { Prisma } from '../generated/prisma/client';
import { JOBS_SCHEMA } from '../jobs/job-definitions';
import { errorSummary } from '../jobs/job-errors';
import { PrismaService } from '../tenancy/prisma.service';
import { getLogger } from '../telemetry/logger';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
/** The text form of a `created_on` value in a cursor: UTC with microseconds (the precision of PostgreSQL). */
const CURSOR_TIME = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{6}Z$/;

const readErrors = metrics
  .getMeter('personallife-api')
  .createCounter('personallife.admin.jobs.read_errors', {
    description: 'Reads of the pg-boss tables by the jobs panel that failed',
  });

/** The counts and the last end times of one queue. */
export interface QueueStats {
  counts: AdminJobCounts;
  lastCompletedAt: Date | null;
  lastFailedAt: Date | null;
}

export interface JobRow {
  id: string;
  queue: string;
  state: AdminJobState;
  singletonKey: string | null;
  tenantId: string | null;
  retryCount: number;
  retryLimit: number;
  createdOn: Date;
  startedOn: Date | null;
  completedOn: Date | null;
}

export interface JobDetailRow extends JobRow {
  data: unknown;
  output: unknown;
}

interface RawJobRow {
  id: string;
  name: string;
  state: AdminJobState;
  singleton_key: string | null;
  tenant_id: string | null;
  retry_count: number;
  retry_limit: number;
  created_on: Date;
  started_on: Date | null;
  completed_on: Date | null;
  cursor_time: string;
}

interface RawStatsRow {
  name: string;
  created: number;
  retry: number;
  active: number;
  completed: number;
  cancelled: number;
  failed: number;
  last_completed: Date | null;
  last_failed: Date | null;
}

export const EMPTY_COUNTS: AdminJobCounts = {
  created: 0,
  retry: 0,
  active: 0,
  completed: 0,
  cancelled: 0,
  failed: 0,
};

interface Cursor {
  time: string;
  id: string;
}

/** The keyset cursor of the job list: `created_on` (microseconds) and `id` of the last row. */
export function encodeJobCursor(cursor: Cursor): string {
  return Buffer.from(`${cursor.time}|${cursor.id}`, 'utf8').toString('base64url');
}

/** Decodes a job list cursor. A cursor that is not valid gives 400 (it is never ignored). */
export function decodeJobCursor(raw: string | undefined): Cursor | undefined {
  if (raw === undefined) return undefined;
  const [time, id, ...rest] = Buffer.from(raw, 'base64url').toString('utf8').split('|');
  if (rest.length > 0 || !time || !id || !CURSOR_TIME.test(time) || !UUID.test(id)) {
    throw new ValidationError('The cursor is not valid', [
      { path: 'cursor', message: 'Invalid cursor' },
    ]);
  }
  return { time, id };
}

const JOB_TABLE = Prisma.raw(`${JOBS_SCHEMA}.job`);

/** The columns of a job row. `state` is an enum of pg-boss, so the query reads it as text. */
const JOB_COLUMNS = Prisma.sql`
  id, name, state::text AS state, singleton_key, data->>'tenantId' AS tenant_id,
  retry_count, retry_limit, created_on, started_on, completed_on,
  to_char(created_on AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS cursor_time`;

function toJobRow(row: RawJobRow): JobRow {
  return {
    id: row.id,
    queue: row.name,
    state: row.state,
    singletonKey: row.singleton_key,
    tenantId: row.tenant_id !== null && UUID.test(row.tenant_id) ? row.tenant_id : null,
    retryCount: row.retry_count,
    retryLimit: row.retry_limit,
    createdOn: row.created_on,
    startedOn: row.started_on,
    completedOn: row.completed_on,
  };
}

export function toAdminJob(row: JobRow): AdminJob {
  return {
    id: row.id,
    queue: row.queue,
    state: row.state,
    singletonKey: row.singletonKey,
    tenantId: row.tenantId,
    retryCount: row.retryCount,
    retryLimit: row.retryLimit,
    createdOn: row.createdOn.toISOString(),
    startedOn: row.startedOn?.toISOString() ?? null,
    completedOn: row.completedOn?.toISOString() ?? null,
  };
}

/**
 * Read-only access to the pg-boss tables (schema `pgboss`) for the jobs panel. It uses the API role
 * (`DATABASE_URL`), which has the grants of the schema. Every query is a tagged template of Prisma, so each
 * value is a bind parameter. The pg-boss table `job` is partitioned by queue name; the queries read the
 * parent table, so they see every partition.
 */
@Injectable()
export class AdminJobsStore {
  private readonly logger = getLogger('admin.jobs');
  private installed = false;

  constructor(private readonly prisma: PrismaService) {}

  /** The counts in each state and the last end times of `queues`, in one query (no N+1). */
  async stats(queues: readonly string[]): Promise<Map<string, QueueStats>> {
    await this.requireSchema();
    if (queues.length === 0) return new Map();
    const rows = await this.read(
      'stats',
      () =>
        this.prisma.base.$queryRaw<RawStatsRow[]>`
        SELECT name,
          count(*) FILTER (WHERE state = 'created')::int AS created,
          count(*) FILTER (WHERE state = 'retry')::int AS retry,
          count(*) FILTER (WHERE state = 'active')::int AS active,
          count(*) FILTER (WHERE state = 'completed')::int AS completed,
          count(*) FILTER (WHERE state = 'cancelled')::int AS cancelled,
          count(*) FILTER (WHERE state = 'failed')::int AS failed,
          max(completed_on) FILTER (WHERE state = 'completed') AS last_completed,
          max(completed_on) FILTER (WHERE state = 'failed') AS last_failed
        FROM ${JOB_TABLE}
        WHERE name IN (${Prisma.join([...queues])})
        GROUP BY name`,
    );
    return new Map(
      rows.map((row) => [
        row.name,
        {
          counts: {
            created: row.created,
            retry: row.retry,
            active: row.active,
            completed: row.completed,
            cancelled: row.cancelled,
            failed: row.failed,
          },
          lastCompletedAt: row.last_completed,
          lastFailedAt: row.last_failed,
        },
      ]),
    );
  }

  /** One page of jobs, newest first, with a keyset cursor on (`created_on`, `id`). */
  async list(
    queues: readonly string[],
    query: ListAdminJobsQuery,
  ): Promise<{ items: JobRow[]; nextCursor: string | null }> {
    await this.requireSchema();
    const cursor = decodeJobCursor(query.cursor);
    if (queues.length === 0) return { items: [], nextCursor: null };
    const filters: Prisma.Sql[] = [Prisma.sql`name IN (${Prisma.join([...queues])})`];
    if (query.state)
      filters.push(Prisma.sql`state = ${query.state}::${Prisma.raw(`${JOBS_SCHEMA}.job_state`)}`);
    if (query.tenantId) filters.push(Prisma.sql`data->>'tenantId' = ${query.tenantId}`);
    if (query.from) filters.push(Prisma.sql`created_on >= ${query.from}::timestamptz`);
    if (query.to) filters.push(Prisma.sql`created_on <= ${query.to}::timestamptz`);
    if (cursor) {
      filters.push(
        Prisma.sql`(created_on, id) < (${cursor.time}::timestamptz, ${cursor.id}::uuid)`,
      );
    }
    const rows = await this.read(
      'list',
      () =>
        this.prisma.base.$queryRaw<RawJobRow[]>`
        SELECT ${JOB_COLUMNS}
        FROM ${JOB_TABLE}
        WHERE ${Prisma.join(filters, ' AND ')}
        ORDER BY created_on DESC, id DESC
        LIMIT ${query.limit + 1}`,
    );
    const page = rows.slice(0, query.limit);
    const last = page[page.length - 1];
    const nextCursor =
      rows.length > query.limit && last
        ? encodeJobCursor({ time: last.cursor_time, id: last.id })
        : null;
    return { items: page.map(toJobRow), nextCursor };
  }

  /** One job with its payload and its output, or null. */
  async find(queue: string, id: string): Promise<JobDetailRow | null> {
    await this.requireSchema();
    const rows = await this.read(
      'find',
      () =>
        this.prisma.base.$queryRaw<(RawJobRow & { data: unknown; output: unknown })[]>`
        SELECT ${JOB_COLUMNS}, data, output
        FROM ${JOB_TABLE}
        WHERE name = ${queue} AND id = ${id}::uuid`,
    );
    const row = rows[0];
    return row ? { ...toJobRow(row), data: row.data, output: row.output } : null;
  }

  /**
   * The pg-boss tables exist only after the install step (`db:jobs:install`). Without them the panel
   * answers 503 `JOBS_DISABLED`, not a 500. When the check passes one time, it is not done again.
   */
  private async requireSchema(): Promise<void> {
    if (this.installed) return;
    const rows = await this.read(
      'schema',
      () =>
        this.prisma.base.$queryRaw<{ installed: boolean }[]>`
        SELECT to_regclass(${`${JOBS_SCHEMA}.job`}) IS NOT NULL AS installed`,
    );
    if (rows[0]?.installed !== true) {
      readErrors.add(1, { 'jobs.read': 'schema' });
      this.logger.error({ schema: JOBS_SCHEMA }, 'jobs panel: the pg-boss schema is not installed');
      throw new DomainError('JOBS_DISABLED', 503, 'The pg-boss schema is not installed');
    }
    this.installed = true;
  }

  private async read<T>(operation: string, query: () => Promise<T>): Promise<T> {
    try {
      return await query();
    } catch (error) {
      readErrors.add(1, { 'jobs.read': operation });
      const message = error instanceof Error ? error.message : String(error);
      this.logger.error(
        { operation, ...errorSummary(error), message },
        'jobs panel: a read of the pg-boss tables failed',
      );
      throw error;
    }
  }
}
