import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import type { Pool } from 'pg';
import type { PoolClient } from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { TENANT_MODELS } from '../../src/tenancy/tenant-extension';
import { createTestDatabase, createTestPool, endPool } from './harness';
import type { TestDatabase } from './harness';

const SCHEMA = path.resolve(__dirname, '..', '..', '..', '..', 'prisma', 'schema.prisma');

/** Table name of each model, from `@@map` in the schema. */
function tableNames(): Map<string, string> {
  const source = readFileSync(SCHEMA, 'utf8');
  const tables = new Map<string, string>();
  for (const match of source.matchAll(/model\s+(\w+)\s*\{([\s\S]*?)\n\}/g)) {
    const map = match[2]!.match(/@@map\("([^"]+)"\)/);
    tables.set(match[1]!, map ? map[1]! : match[1]!);
  }
  return tables;
}

const TENANT_A = randomUUID();
const TENANT_B = randomUUID();

/**
 * One row of every tenant table for tenant A. The test fails when a tenant model has no fixture here,
 * so a new table cannot escape the isolation proof.
 */
async function createFixture(db: TestDatabase): Promise<Set<string>> {
  const covered = new Set<string>();
  const o = db.owner;
  const trainer = await o.user.create({
    data: { email: `rls-${Date.now()}@test.local`, name: 'RLS Trainer', passwordHash: 'x' },
  });
  await o.tenant.createMany({
    data: [
      { id: TENANT_A, name: 'A' },
      { id: TENANT_B, name: 'B' },
    ],
  });
  const add = (model: string) => covered.add(model);

  await o.tenantDataKey.create({ data: { tenantId: TENANT_A, wrappedKey: new Uint8Array(40) } });
  add('TenantDataKey');
  const role = await o.role.create({
    data: { tenantId: TENANT_A, key: 'CUSTOM', scope: 'TENANT' },
  });
  add('Role');
  await o.membership.create({ data: { userId: trainer.id, tenantId: TENANT_A, roleId: role.id } });
  add('Membership');
  const client = await o.client.create({
    data: { tenantId: TENANT_A, trainerId: trainer.id, name: 'C', modality: 'PRESENCIAL' },
  });
  add('Client');
  await o.consent.create({
    data: { tenantId: TENANT_A, clientId: client.id, termsVersion: '1', healthDataConsent: true },
  });
  add('Consent');
  await o.clientModalityChange.create({
    data: { tenantId: TENANT_A, clientId: client.id, to: 'PRESENCIAL', changedBy: trainer.id },
  });
  add('ClientModalityChange');
  await o.clientEntitlement.create({
    data: {
      tenantId: TENANT_A,
      clientId: client.id,
      feature: 'POSTURE_ASSESSMENT',
      enabled: true,
      changedBy: trainer.id,
    },
  });
  add('ClientEntitlement');
  const assessment = await o.assessment.create({
    data: {
      tenantId: TENANT_A,
      clientId: client.id,
      trainerId: trainer.id,
      type: 'SKINFOLD',
      performedAt: new Date(),
    },
  });
  add('Assessment');
  await o.skinfoldAssessment.create({
    data: {
      assessmentId: assessment.id,
      tenantId: TENANT_A,
      protocol: 'JP7_SIRI',
      formulaVersion: 1,
      sex: 'MALE',
      ageYears: 30,
      heightCm: 180,
      weightKg: 80,
      targetFatPct: 15,
      folds: {},
      girths: {},
      sumFoldsMm: 1,
      bodyDensity: 1,
      fatPct: 1,
      fatMassKg: 1,
      leanMassKg: 1,
      idealWeightKg: 1,
    },
  });
  add('SkinfoldAssessment');
  const posture = await o.assessment.create({
    data: {
      tenantId: TENANT_A,
      clientId: client.id,
      trainerId: trainer.id,
      type: 'POSTURE',
      performedAt: new Date(),
    },
  });
  await o.postureAssessment.create({
    data: {
      assessmentId: posture.id,
      tenantId: TENANT_A,
      checklistVersion: 1,
      findings: [],
      photoKeys: [],
    },
  });
  add('PostureAssessment');
  const template = await o.anamnesisTemplate.create({
    data: { tenantId: TENANT_A, name: 'T', version: 1, schema: { sections: [] } },
  });
  add('AnamnesisTemplate');
  await o.anamnesis.create({
    data: {
      tenantId: TENANT_A,
      clientId: client.id,
      templateId: template.id,
      templateVersion: 1,
      modalityAtRequest: 'PRESENCIAL',
      requestedById: trainer.id,
      expiresAt: new Date(),
    },
  });
  add('Anamnesis');
  const exercise = await o.exercise.create({ data: { tenantId: TENANT_A, name: 'E' } });
  add('Exercise');
  // Section 15.7: the media of tenant A on a platform exercise must not be visible to tenant B.
  const platformExercise = await o.exercise.findFirstOrThrow({ where: { tenantId: null } });
  await o.exerciseMedia.create({
    data: {
      tenantId: TENANT_A,
      exerciseId: platformExercise.id,
      kind: 'IMAGE',
      status: 'READY',
      position: 0,
      createdById: trainer.id,
    },
  });
  add('ExerciseMedia');
  // Patch 2 (section 16.1): the service plans of the trainer and the plan of each client.
  const servicePlan = await o.servicePlan.create({
    data: {
      tenantId: TENANT_A,
      name: 'Consultoria mensal',
      priceCents: 30000,
      period: 'MONTHLY',
      createdById: trainer.id,
    },
  });
  add('ServicePlan');
  await o.clientServicePlan.create({
    data: {
      tenantId: TENANT_A,
      clientId: client.id,
      planId: servicePlan.id,
      priceCents: 30000,
      period: 'MONTHLY',
      startsOn: new Date('2026-10-18'),
      assignedById: trainer.id,
    },
  });
  add('ClientServicePlan');
  // Notices plan, step 1: the in-app notices of the tenant owner.
  await o.notice.create({
    data: {
      tenantId: TENANT_A,
      userId: trainer.id,
      type: 'CLIENT_REPLIED',
      subjectKey: `client:${client.id}`,
      clientId: client.id,
    },
  });
  add('Notice');
  // Notices plan, step 6: the log of the urgent notice e-mails.
  await o.noticeMailLog.create({
    data: { tenantId: TENANT_A, userId: trainer.id, type: 'QUOTA_100', sentAt: new Date() },
  });
  add('NoticeMailLog');
  await o.whatsappSender.create({
    data: {
      tenantId: TENANT_A,
      instanceName: randomUUID(),
      tokenCiphertext: new Uint8Array(40),
      keyVersion: 1,
    },
  });
  add('WhatsappSender');
  const sheet = await o.workoutSheet.create({
    data: { tenantId: TENANT_A, clientId: client.id, trainerId: trainer.id, name: 'S' },
  });
  add('WorkoutSheet');
  const workout = await o.workout.create({
    data: { tenantId: TENANT_A, sheetId: sheet.id, name: 'A', order: 0 },
  });
  add('Workout');
  await o.workoutExercise.create({
    data: {
      tenantId: TENANT_A,
      workoutId: workout.id,
      exerciseId: exercise.id,
      order: 0,
      sets: 3,
      reps: '10',
    },
  });
  add('WorkoutExercise');
  await o.magicLink.create({
    data: {
      tenantId: TENANT_A,
      clientId: client.id,
      type: 'CLIENT',
      tokenHash: `h-${TENANT_A}`,
      createdById: trainer.id,
    },
  });
  add('MagicLink');
  const session = await o.trainingSession.create({
    data: {
      id: randomUUID(),
      tenantId: TENANT_A,
      clientId: client.id,
      sheetId: sheet.id,
      workoutId: workout.id,
      startedAt: new Date(),
      recordedBy: 'TRAINER',
      recordedById: trainer.id,
      mode: 'IN_PERSON',
    },
  });
  add('TrainingSession');
  await o.setLog.create({
    data: {
      id: randomUUID(),
      tenantId: TENANT_A,
      sessionId: session.id,
      exerciseId: exercise.id,
      setNumber: 1,
      loggedAt: new Date(),
    },
  });
  add('SetLog');
  await o.auditLog.create({
    data: { tenantId: TENANT_A, actorType: 'USER', actorId: trainer.id, action: 'test' },
  });
  add('AuditLog');
  await o.idempotencyKey.create({
    data: {
      scope: 'user:x',
      key: 'k',
      tenantId: TENANT_A,
      requestHash: 'h',
      statusCode: 200,
      response: {},
      expiresAt: new Date(Date.now() + 24 * 3600 * 1000),
    },
  });
  add('IdempotencyKey');
  return covered;
}

async function withTenant<T>(
  pool: Pool,
  tenantId: string | null,
  fn: (client: PoolClient) => Promise<T>,
): Promise<T> {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    if (tenantId) await client.query(`SELECT set_config('app.tenant_id', $1, true)`, [tenantId]);
    const result = await fn(client);
    await client.query('COMMIT');
    return result;
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
  }
}

describe('row level security on every tenant table (RC04)', () => {
  let db: TestDatabase;
  let appPool: Pool;
  let covered: Set<string>;
  const tables = tableNames();

  beforeAll(async () => {
    db = await createTestDatabase();
    appPool = createTestPool(db.appUrl, 2);
    covered = await createFixture(db);
  });

  afterAll(async () => {
    await endPool(appPool);
    await db.drop();
  });

  it('the fixture covers every model with tenantId (from the generated client)', () => {
    expect(TENANT_MODELS.size).toBeGreaterThanOrEqual(21);
    for (const model of TENANT_MODELS) expect(covered, `fixture for ${model}`).toContain(model);
    for (const model of TENANT_MODELS)
      expect(tables.has(model), `table name of ${model}`).toBe(true);
  });

  it('every tenant table has RLS enabled and forced', async () => {
    const rows = await db.ownerPool.query<{
      relname: string;
      relrowsecurity: boolean;
      relforcerowsecurity: boolean;
    }>(
      `SELECT relname, relrowsecurity, relforcerowsecurity FROM pg_class WHERE relkind = 'r' AND relnamespace = 'public'::regnamespace`,
    );
    const byTable = new Map(rows.rows.map((row) => [row.relname, row]));
    for (const model of TENANT_MODELS) {
      const table = tables.get(model)!;
      const info = byTable.get(table);
      expect(info, table).toBeDefined();
      expect(info!.relrowsecurity, `${table} ENABLE RLS`).toBe(true);
      expect(info!.relforcerowsecurity, `${table} FORCE RLS`).toBe(true);
    }
  });

  it.each([...TENANT_MODELS].map((model) => [model]))(
    '%s: tenant B reads zero rows of tenant A and cannot update or delete them',
    async (model) => {
      const table = tables.get(model)!;
      const countA = async (tenant: string | null): Promise<number> =>
        withTenant(appPool, tenant, async (c) =>
          Number(
            (
              await c.query(`SELECT count(*) AS n FROM "${table}" WHERE "tenantId" = $1`, [
                TENANT_A,
              ])
            ).rows[0].n,
          ),
        );
      expect(await countA(TENANT_A), `${table} visible to A`).toBeGreaterThanOrEqual(1);
      expect(await countA(TENANT_B), `${table} hidden from B`).toBe(0);
      expect(await countA(null), `${table} hidden without a context`).toBe(0);

      const updated = await withTenant(
        appPool,
        TENANT_B,
        async (c) =>
          (
            await c.query(`UPDATE "${table}" SET "tenantId" = "tenantId" WHERE "tenantId" = $1`, [
              TENANT_A,
            ])
          ).rowCount,
      );
      expect(updated, `${table} update from B`).toBe(0);
      const deleted = await withTenant(
        appPool,
        TENANT_B,
        async (c) =>
          (await c.query(`DELETE FROM "${table}" WHERE "tenantId" = $1`, [TENANT_A])).rowCount,
      );
      expect(deleted, `${table} delete from B`).toBe(0);
      // Tenant B cannot move a row of A into B either (the USING clause hides it).
      const moved = await withTenant(
        appPool,
        TENANT_B,
        async (c) =>
          (
            await c.query(`UPDATE "${table}" SET "tenantId" = $2 WHERE "tenantId" = $1`, [
              TENANT_A,
              TENANT_B,
            ])
          ).rowCount,
      );
      expect(moved, `${table} move from A to B`).toBe(0);
    },
  );

  it('a write with a foreign tenantId is rejected by WITH CHECK', async () => {
    await expect(
      withTenant(appPool, TENANT_B, (c) =>
        c.query(
          `INSERT INTO "audit_logs" ("id", "tenantId", "actorType", "actorId", "action") VALUES ($1, $2, 'SYSTEM', 'x', 'test')`,
          [randomUUID(), TENANT_A],
        ),
      ),
    ).rejects.toThrow(/row-level security/);
    await expect(
      withTenant(appPool, TENANT_B, (c) =>
        c.query(`UPDATE "clients" SET "tenantId" = $1`, [TENANT_A]),
      ),
    ).resolves.toBeDefined();
  });

  it('platform rows (tenantId NULL) are readable in a tenant context but not writable by the API role', async () => {
    const exercises = await withTenant(appPool, TENANT_B, async (c) =>
      Number(
        (await c.query(`SELECT count(*) AS n FROM "exercises" WHERE "tenantId" IS NULL`)).rows[0].n,
      ),
    );
    expect(exercises).toBe(6);
    const roles = await withTenant(appPool, TENANT_B, async (c) =>
      Number(
        (await c.query(`SELECT count(*) AS n FROM "roles" WHERE "tenantId" IS NULL`)).rows[0].n,
      ),
    );
    expect(roles).toBe(4);
    await expect(
      withTenant(appPool, TENANT_B, (c) =>
        c.query(`INSERT INTO "exercises" ("id", "name", "updatedAt") VALUES ($1, 'rogue', now())`, [
          randomUUID(),
        ]),
      ),
    ).rejects.toThrow(/row-level security/);
    const rogueUpdate = await withTenant(
      appPool,
      TENANT_B,
      async (c) =>
        (await c.query(`UPDATE "exercises" SET "name" = 'rogue' WHERE "tenantId" IS NULL`))
          .rowCount,
    );
    expect(rogueUpdate).toBe(0);
  });

  it('platform media (tenantId NULL) is readable in a tenant context but not writable by the API role', async () => {
    const exercise = await db.owner.exercise.findFirstOrThrow({ where: { tenantId: null } });
    const media = await db.owner.exerciseMedia.create({
      data: {
        exerciseId: exercise.id,
        kind: 'YOUTUBE',
        status: 'READY',
        position: 1,
        youtubeId: 'dQw4w9WgXcQ',
      },
    });
    const visible = await withTenant(appPool, TENANT_B, async (c) =>
      Number(
        (await c.query(`SELECT count(*) AS n FROM "exercise_media" WHERE "id" = $1`, [media.id]))
          .rows[0].n,
      ),
    );
    expect(visible).toBe(1);
    await expect(
      withTenant(appPool, TENANT_B, (c) =>
        c.query(
          `INSERT INTO "exercise_media" ("id", "exerciseId", "kind", "position", "updatedAt") VALUES ($1, $2, 'IMAGE', 0, now())`,
          [randomUUID(), exercise.id],
        ),
      ),
    ).rejects.toThrow(/row-level security/);
    const rogue = await withTenant(
      appPool,
      TENANT_B,
      async (c) =>
        (
          await c.query(`UPDATE "exercise_media" SET "caption" = 'rogue' WHERE "id" = $1`, [
            media.id,
          ])
        ).rowCount,
    );
    expect(rogue).toBe(0);
    const removed = await withTenant(
      appPool,
      TENANT_B,
      async (c) =>
        (await c.query(`DELETE FROM "exercise_media" WHERE "id" = $1`, [media.id])).rowCount,
    );
    expect(removed).toBe(0);
  });

  it('a YOUTUBE item needs a video id, and only a YOUTUBE item has one', async () => {
    const exercise = await db.owner.exercise.findFirstOrThrow({ where: { tenantId: null } });
    const insert = (kind: string, youtubeId: string | null) =>
      db.ownerPool.query(
        `INSERT INTO "exercise_media" ("id", "exerciseId", "kind", "position", "youtubeId", "updatedAt") VALUES ($1, $2, $3, 0, $4, now())`,
        [randomUUID(), exercise.id, kind, youtubeId],
      );
    await expect(insert('YOUTUBE', null)).rejects.toThrow(/exercise_media_youtube_check/);
    await expect(insert('IMAGE', 'dQw4w9WgXcQ')).rejects.toThrow(/exercise_media_youtube_check/);
  });

  it('the API role has no BYPASSRLS and the admin role has it', async () => {
    const rows = await db.ownerPool.query<{ rolname: string; rolbypassrls: boolean }>(
      `SELECT rolname, rolbypassrls FROM pg_roles WHERE rolname IN ('personallife_app', 'personallife_admin', 'pl_app', 'pl_admin')`,
    );
    const byName = new Map(rows.rows.map((row) => [row.rolname, row.rolbypassrls]));
    expect(byName.get('personallife_app')).toBe(false);
    expect(byName.get('pl_app')).toBe(false);
    expect(byName.get('personallife_admin')).toBe(true);
  });
});
