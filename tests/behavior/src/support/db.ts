/**
 * Direct database access for the steps that need data of another slice (the client row) or data
 * that no trainer endpoint exposes (audit rows, the client alert flag). Uses `BDD_DATABASE_URL`,
 * an owner or admin connection (BYPASSRLS), for example the `DATABASE_URL_MIGRATE` of the API.
 */
import { AfterAll } from '@cucumber/cucumber';
import { Pool } from 'pg';

let pool: Pool | undefined;

export function dbUrl(): string {
  const url = process.env.BDD_DATABASE_URL;
  if (!url) {
    throw new Error(
      'BDD_DATABASE_URL is not set. The anamnesis steps read the audit log and create the client row directly in the database.',
    );
  }
  return url;
}

function getPool(): Pool {
  if (!pool) pool = new Pool({ connectionString: dbUrl(), max: 2 });
  return pool;
}

export async function query<T extends Record<string, unknown>>(
  text: string,
  values: unknown[] = [],
): Promise<T[]> {
  const result = await getPool().query<T>(text, values);
  return result.rows;
}

/** The tenant membership of the trainer that the suite logs in with. */
export async function trainerIds(email: string): Promise<{ userId: string; tenantId: string }> {
  const rows = await query<{ userId: string; tenantId: string }>(
    `SELECT u."id" AS "userId", m."tenantId" AS "tenantId"
       FROM "users" u JOIN "memberships" m ON m."userId" = u."id"
      WHERE u."email" = $1 AND m."tenantId" IS NOT NULL
      LIMIT 1`,
    [email],
  );
  const row = rows[0];
  if (!row) throw new Error(`no tenant membership for ${email}`);
  return row;
}

export async function insertClient(input: {
  tenantId: string;
  trainerId: string;
  name: string;
  modality: 'PRESENCIAL' | 'CONSULTORIA' | 'HIBRIDO';
}): Promise<string> {
  const rows = await query<{ id: string }>(
    `INSERT INTO "clients" ("id", "tenantId", "trainerId", "name", "modality", "status", "createdAt", "updatedAt")
     VALUES (gen_random_uuid(), $1, $2, $3, $4::"ClientModality", 'ACTIVE', now(), now())
     RETURNING "id"`,
    [input.tenantId, input.trainerId, input.name, input.modality],
  );
  return rows[0]!.id;
}

export async function countAuditRows(action: string, targetId: string): Promise<number> {
  const rows = await query<{ count: string }>(
    `SELECT count(*)::text AS count FROM "audit_logs" WHERE "action" = $1 AND "targetId" = $2`,
    [action, targetId],
  );
  return Number(rows[0]?.count ?? 0);
}

export async function anamnesisStatus(id: string): Promise<string | undefined> {
  const rows = await query<{ status: string }>(`SELECT "status" FROM "anamneses" WHERE "id" = $1`, [
    id,
  ]);
  return rows[0]?.status;
}

export async function clientMedicalAlert(id: string): Promise<boolean | undefined> {
  const rows = await query<{ alert: boolean }>(
    `SELECT "medicalClearanceAlert" AS alert FROM "clients" WHERE "id" = $1`,
    [id],
  );
  return rows[0]?.alert;
}

AfterAll(async function () {
  if (pool) {
    await pool.end();
    pool = undefined;
  }
});
