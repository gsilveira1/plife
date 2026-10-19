import { Pool } from 'pg';
import { DEFAULT_MEDIA_RETRY, createBoss } from './boss';
import { ensureMediaProcessQueues } from './media-queues';
import { JOBS_SCHEMA } from './job-definitions';

/** The group role of the API. The LOGIN roles of the API are members of it. */
export const JOBS_APP_ROLE = 'personallife_app';

/** The time index of the jobs panel list (finding P2-A4). */
export const JOB_CREATED_INDEX = 'personallife_job_created_i';

export interface InstallResult {
  schema: string;
  version: number | null;
}

/**
 * Installs or migrates the pg-boss objects in the schema `pgboss`, then grants their use to the API role.
 * Run it with the migration role (`DATABASE_URL_MIGRATE`) after `prisma migrate deploy`, because the
 * migration `jobs-runner_pgboss_schema` creates the schema. It is idempotent: pg-boss skips a schema that
 * is at its version, and the grants are the same each time. It also creates the queue `media.process`
 * (patch 1), because the API can send it before a worker starts.
 */
export async function installJobsSchema(connectionString: string): Promise<InstallResult> {
  const pool = new Pool({
    connectionString,
    max: 1,
    application_name: 'personallife-jobs-install',
  });
  try {
    const schema = await pool.query<{ exists: boolean }>(
      'SELECT EXISTS (SELECT 1 FROM pg_namespace WHERE nspname = $1) AS "exists"',
      [JOBS_SCHEMA],
    );
    if (!schema.rows[0]?.exists) {
      throw new Error(
        `The schema "${JOBS_SCHEMA}" does not exist. Run "prisma migrate deploy" before the jobs install.`,
      );
    }
    const boss = createBoss({
      connectionString,
      applicationName: 'personallife-jobs-install',
      migrate: true,
      worker: false,
      max: 1,
    });
    await boss.start();
    try {
      // Patch 1: the API sends `media.process` before a worker starts, so the queue must exist now.
      await ensureMediaProcessQueues(boss, DEFAULT_MEDIA_RETRY);
    } finally {
      await boss.stop({ graceful: false });
    }
    // Finding P2-A4: the job list of the admin panel reads the jobs newest first in a time range. pg-boss
    // has no index on `created_on`. The index is on the partitioned table, so each partition gets it. It is
    // created again when a new pg-boss version replaces the table. The name has the project prefix, so it
    // does not meet a pg-boss name.
    await pool.query(
      `CREATE INDEX IF NOT EXISTS ${JOB_CREATED_INDEX} ON ${JOBS_SCHEMA}.job (created_on DESC, id DESC)`,
    );
    await pool.query(`
      GRANT USAGE ON SCHEMA ${JOBS_SCHEMA} TO ${JOBS_APP_ROLE};
      GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA ${JOBS_SCHEMA} TO ${JOBS_APP_ROLE};
      GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA ${JOBS_SCHEMA} TO ${JOBS_APP_ROLE};
      GRANT EXECUTE ON ALL FUNCTIONS IN SCHEMA ${JOBS_SCHEMA} TO ${JOBS_APP_ROLE};
    `);
    const version = await pool.query<{ version: string }>(
      `SELECT version::text AS version FROM ${JOBS_SCHEMA}.version LIMIT 1`,
    );
    const raw = version.rows[0]?.version;
    return { schema: JOBS_SCHEMA, version: raw === undefined ? null : Number(raw) };
  } finally {
    await pool.end();
  }
}
