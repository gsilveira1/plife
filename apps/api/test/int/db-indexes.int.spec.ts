import { randomUUID } from 'node:crypto';
import type { PoolClient } from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createTestDatabase } from './harness';
import type { TestDatabase } from './harness';

/**
 * Review finding A8: the hot queries can use an index. The tables of a test database are small, so the
 * planner selects a sequential scan by default. `enable_seqscan = off` makes the planner use an index when
 * one matches the query, and the test reads the plan.
 */
describe('database indexes (A8)', () => {
  let db: TestDatabase;
  let session: PoolClient;
  const tenantId = randomUUID();
  const id = randomUUID();

  async function planOf(sql: string, params: unknown[]): Promise<string> {
    const result = await session.query<{ 'QUERY PLAN': string }>(`EXPLAIN ${sql}`, params);
    return result.rows.map((row) => row['QUERY PLAN']).join('\n');
  }

  beforeAll(async () => {
    db = await createTestDatabase();
    session = await db.ownerPool.connect();
    await session.query('SET enable_seqscan = off');
  });

  afterAll(async () => {
    session.release();
    await db.drop();
  });

  it('the RESTRICT foreign key check of a workout delete uses training_sessions_workoutId_idx', async () => {
    const plan = await planOf('SELECT 1 FROM "training_sessions" WHERE "workoutId" = $1', [id]);
    expect(plan).toContain('training_sessions_workoutId_idx');
  });

  it('the links of one anamnesis use magic_links_tenantId_anamnesisId_idx', async () => {
    const plan = await planOf(
      `SELECT "id" FROM "magic_links"
       WHERE "tenantId" = $1 AND "type" = 'ANAMNESIS' AND "anamnesisId" = ANY($2::uuid[]) AND "revokedAt" IS NULL`,
      [tenantId, [id]],
    );
    expect(plan).toContain('magic_links_tenantId_anamnesisId_idx');
  });

  it('the workout items of one exercise use workout_exercises_tenantId_exerciseId_idx', async () => {
    const plan = await planOf(
      'SELECT "id" FROM "workout_exercises" WHERE "tenantId" = $1 AND "exerciseId" = $2',
      [tenantId, id],
    );
    expect(plan).toContain('workout_exercises_tenantId_exerciseId_idx');
  });

  it('the keyset page of the client list reads clients_tenantId_name_id_idx in order, with no sort', async () => {
    const plan = await planOf(
      `SELECT "id", "name" FROM "clients"
       WHERE "tenantId" = $1 AND "deletedAt" IS NULL AND ("name" > $2 OR ("name" = $2 AND "id" > $3))
       ORDER BY "name" ASC, "id" ASC LIMIT 21`,
      [tenantId, 'Ana', id],
    );
    expect(plan).toContain('clients_tenantId_name_id_idx');
    expect(plan).not.toMatch(/\bSort\b/);
  });

  it('patch 1: the media of one exercise for the tenant and the platform use the exerciseId index', async () => {
    const plan = await planOf(
      `SELECT "id" FROM "exercise_media"
       WHERE "exerciseId" = $1 AND ("tenantId" = $2 OR "tenantId" IS NULL) AND "deletedAt" IS NULL
       ORDER BY "position"`,
      [id, tenantId],
    );
    expect(plan).toContain('exercise_media_exerciseId_tenantId_position_idx');
  });

  it('patch 1: the storage quota of one tenant uses exercise_media_tenantId_idx', async () => {
    const plan = await planOf(
      'SELECT COALESCE(SUM("bytes"), 0) FROM "exercise_media" WHERE "tenantId" = $1 AND "deletedAt" IS NULL',
      [tenantId],
    );
    expect(plan).toContain('exercise_media_tenantId_idx');
  });

  it('patch 1: the worker sweeps use the partial indexes', async () => {
    const stuck = await planOf(
      `SELECT "id" FROM "exercise_media" WHERE "status" IN ('PENDING', 'PROCESSING') AND "createdAt" < $1`,
      [new Date()],
    );
    expect(stuck).toContain('exercise_media_status_createdAt_idx');
    const deleted = await planOf(
      'SELECT "id" FROM "exercise_media" WHERE "deletedAt" IS NOT NULL AND "deletedAt" < $1',
      [new Date()],
    );
    expect(deleted).toContain('exercise_media_deletedAt_idx');
    const raw = await planOf(
      'SELECT "id" FROM "exercise_media" WHERE "rawKey" IS NOT NULL AND "processedAt" < $1',
      [new Date()],
    );
    expect(raw).toContain('exercise_media_processedAt_idx');
  });

  it('notices plan, step 3: the LGPD purge of one client uses notices_tenantId_clientId_idx', async () => {
    const plan = await planOf('DELETE FROM "notices" WHERE "tenantId" = $1 AND "clientId" = $2', [
      tenantId,
      id,
    ]);
    expect(plan).toContain('notices_tenantId_clientId_idx');
  });
});
