import { execFileSync } from 'node:child_process';
import path from 'node:path';
import { SYSTEM_ROLES } from '@personallife/authz';
import { REPDB_SOURCE } from '@personallife/contracts';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createTestApp, createTestDatabase, insertClient, registerTrainer } from './harness';
import type { TestApp, TestDatabase, TrainerSession } from './harness';

const REPO_ROOT = path.resolve(__dirname, '..', '..', '..', '..');
const SAMPLE_FILE = path.join(REPO_ROOT, 'prisma', 'seeds', 'exercises.sample.json');

describe('exercise library (section 8.3)', () => {
  let db: TestDatabase;
  let app: TestApp;
  let trainer: TrainerSession;
  let other: TrainerSession;
  const auth = (token: string) => ({ Authorization: `Bearer ${token}` });

  beforeAll(async () => {
    db = await createTestDatabase();
    app = await createTestApp(db);
    trainer = await registerTrainer(app.http, 'exercises');
    other = await registerTrainer(app.http, 'exercises-other');
  });

  afterAll(async () => {
    await app.close();
    await db.drop();
  });

  it('the sample import maps the RepDB rows with the pt-BR overlay and is idempotent (upsert)', async () => {
    const before = await db.owner.exercise.count({ where: { tenantId: null } });
    expect(before).toBe(6);
    execFileSync('pnpm', ['--filter', '@personallife/prisma', 'seed:exercises'], {
      cwd: REPO_ROOT,
      env: {
        ...process.env,
        DATABASE_URL_MIGRATE: db.ownerUrl,
        SEED_EXERCISES_FILE: SAMPLE_FILE,
      },
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    expect(await db.owner.exercise.count({ where: { tenantId: null } })).toBe(6);
    expect(await db.owner.exercise.count({ where: { source: { not: REPDB_SOURCE } } })).toBe(0);

    const wheel = await db.owner.exercise.findUniqueOrThrow({
      where: { source_sourceId: { source: REPDB_SOURCE, sourceId: 'ab-wheel-rollout' } },
    });
    expect(wheel).toMatchObject({
      tenantId: null,
      name: 'Abdominal com roda',
      nameEn: 'Ab Wheel Rollout',
      force: 'PULL',
      level: 'INTERMEDIATE',
      mechanic: 'COMPOUND',
      equipment: 'OTHER',
      category: 'STRENGTH',
      primaryMuscles: ['ABDOMINALS'],
      secondaryMuscles: ['SHOULDERS', 'LATS', 'CHEST'],
      tags: ['core_focus'],
      isUnilateral: false,
      active: true,
    });
    expect(Number(wheel.met)).toBe(6);
    expect(wheel.description).toMatch(/^Exercício de core/);
    expect(wheel.instructions).toHaveLength(5);
    expect(wheel.instructions[0]).toMatch(/^Ajoelhe-se/);
    expect(wheel.tips.length).toBeGreaterThan(0);
    const stretch = await db.owner.exercise.findUniqueOrThrow({
      where: { source_sourceId: { source: REPDB_SOURCE, sourceId: 'butterfly-stretch' } },
    });
    expect(stretch).toMatchObject({
      name: 'Alongamento borboleta',
      category: 'STRETCHING',
      force: 'STATIC',
      equipment: 'BODY_ONLY',
      primaryMuscles: ['ADDUCTORS'],
      secondaryMuscles: ['QUADRICEPS'],
    });
    const banded = await db.owner.exercise.findUniqueOrThrow({
      where: { source_sourceId: { source: REPDB_SOURCE, sourceId: 'banded-adductor-stretch' } },
    });
    expect(banded).toMatchObject({ equipment: 'BANDS', isUnilateral: true });
    const clean = await db.owner.exercise.findUniqueOrThrow({
      where: { source_sourceId: { source: REPDB_SOURCE, sourceId: 'clean' } },
    });
    expect(clean).toMatchObject({
      category: 'OLYMPIC_WEIGHTLIFTING',
      force: 'DYNAMIC',
      equipment: 'BARBELL',
      tags: [],
    });
    const kettlebell = await db.owner.exercise.findUniqueOrThrow({
      where: { source_sourceId: { source: REPDB_SOURCE, sourceId: 'double-kettlebell-clean' } },
    });
    expect(kettlebell).toMatchObject({ level: 'EXPERT', equipment: 'KETTLEBELLS' });
  });

  it('lists the platform rows with a keyset page by name and id', async () => {
    const first = await request(app.http)
      .get('/v1/exercises?limit=2')
      .set(auth(trainer.accessToken))
      .expect(200);
    expect(first.body.items).toHaveLength(2);
    expect(first.body.nextCursor).toBeTypeOf('string');
    const second = await request(app.http)
      .get(`/v1/exercises?limit=2&cursor=${encodeURIComponent(first.body.nextCursor)}`)
      .set(auth(trainer.accessToken))
      .expect(200);
    const third = await request(app.http)
      .get(`/v1/exercises?limit=2&cursor=${encodeURIComponent(second.body.nextCursor)}`)
      .set(auth(trainer.accessToken))
      .expect(200);
    expect(third.body.items).toHaveLength(2);
    expect(third.body.nextCursor).toBeNull();
    const items = [...first.body.items, ...second.body.items, ...third.body.items];
    const names: string[] = items.map((e: { name: string }) => e.name);
    expect([...names].sort((a, b) => (a < b ? -1 : 1))).toEqual(names);
    expect(new Set(items.map((e: { id: string }) => e.id)).size).toBe(6);
    const bad = await request(app.http)
      .get('/v1/exercises?cursor=not-a-cursor')
      .set(auth(trainer.accessToken))
      .expect(400);
    expect(bad.body.code).toBe('VALIDATION_FAILED');
  });

  it('filters by q (case-insensitive), category, muscle, equipment, and level', async () => {
    const byName = await request(app.http)
      .get('/v1/exercises?q=ABDOMINAL')
      .set(auth(trainer.accessToken))
      .expect(200);
    expect(byName.body.items.map((e: { name: string }) => e.name)).toEqual([
      'Abdominal com roda',
      'Abdominal tradicional',
    ]);
    const stretching = await request(app.http)
      .get('/v1/exercises?category=STRETCHING')
      .set(auth(trainer.accessToken))
      .expect(200);
    expect(stretching.body.items).toHaveLength(2);
    const olympic = await request(app.http)
      .get('/v1/exercises?category=OLYMPIC_WEIGHTLIFTING')
      .set(auth(trainer.accessToken))
      .expect(200);
    expect(olympic.body.items.map((e: { name: string }) => e.name)).toEqual([
      'Clean (arranco de força)',
    ]);
    const adductors = await request(app.http)
      .get('/v1/exercises?muscle=ADDUCTORS')
      .set(auth(trainer.accessToken))
      .expect(200);
    expect(adductors.body.items.map((e: { name: string }) => e.name)).toContain(
      'Alongamento de adutores com elástico',
    );
    const kettlebell = await request(app.http)
      .get('/v1/exercises?equipment=KETTLEBELLS&level=EXPERT')
      .set(auth(trainer.accessToken))
      .expect(200);
    expect(kettlebell.body.items).toHaveLength(1);
    const invalid = await request(app.http)
      .get('/v1/exercises?category=YOGA')
      .set(auth(trainer.accessToken))
      .expect(400);
    expect(invalid.body.code).toBe('VALIDATION_FAILED');
  });

  it('R-A2: q also matches the English name (nameEn), case-insensitive', async () => {
    const row = await db.owner.exercise.create({
      data: { tenantId: null, name: 'Supino reto (R-A2)', nameEn: 'Barbell Bench Press Xq' },
    });
    const byEnglish = await request(app.http)
      .get('/v1/exercises?q=bench%20press%20XQ')
      .set(auth(trainer.accessToken))
      .expect(200);
    expect(byEnglish.body.items.map((e: { id: string }) => e.id)).toEqual([row.id]);
    // The pt-BR name still matches.
    const byName = await request(app.http)
      .get('/v1/exercises?q=SUPINO%20RETO%20(R-A2)')
      .set(auth(trainer.accessToken))
      .expect(200);
    expect(byName.body.items.map((e: { id: string }) => e.id)).toEqual([row.id]);
    // The other tests count the platform rows.
    await db.owner.exercise.delete({ where: { id: row.id } });
  });

  it('tenant CRUD: create, read, update, scope filters, and the other tenant never sees the row', async () => {
    const created = await request(app.http)
      .post('/v1/exercises')
      .set(auth(trainer.accessToken))
      .send({
        name: 'Agachamento na caixa',
        category: 'STRENGTH',
        equipment: 'BARBELL',
        primaryMuscles: ['QUADRICEPS', 'GLUTES'],
        instructions: ['Sente na caixa', 'Suba'],
      })
      .expect(201);
    expect(created.body).toMatchObject({
      tenantId: trainer.tenantId,
      name: 'Agachamento na caixa',
      active: true,
      source: null,
      level: null,
    });
    const id: string = created.body.id;

    const tenantOnly = await request(app.http)
      .get('/v1/exercises?scope=tenant')
      .set(auth(trainer.accessToken))
      .expect(200);
    expect(tenantOnly.body.items.map((e: { id: string }) => e.id)).toEqual([id]);
    const platformOnly = await request(app.http)
      .get('/v1/exercises?scope=platform&limit=100')
      .set(auth(trainer.accessToken))
      .expect(200);
    expect(platformOnly.body.items).toHaveLength(6);
    const both = await request(app.http)
      .get('/v1/exercises?q=agachamento')
      .set(auth(trainer.accessToken))
      .expect(200);
    expect(both.body.items).toHaveLength(1);

    await request(app.http).get(`/v1/exercises/${id}`).set(auth(trainer.accessToken)).expect(200);
    const crossTenant = await request(app.http)
      .get(`/v1/exercises/${id}`)
      .set(auth(other.accessToken))
      .expect(404);
    expect(crossTenant.body.code).toBe('NOT_FOUND');
    const otherList = await request(app.http)
      .get('/v1/exercises?scope=tenant')
      .set(auth(other.accessToken))
      .expect(200);
    expect(otherList.body.items).toEqual([]);

    const updated = await request(app.http)
      .put(`/v1/exercises/${id}`)
      .set(auth(trainer.accessToken))
      .send({
        name: 'Agachamento na caixa alta',
        level: 'INTERMEDIATE',
        primaryMuscles: ['QUADRICEPS'],
      })
      .expect(200);
    expect(updated.body).toMatchObject({
      name: 'Agachamento na caixa alta',
      level: 'INTERMEDIATE',
    });
    await request(app.http)
      .put(`/v1/exercises/${id}`)
      .set(auth(other.accessToken))
      .send({ name: 'Hack' })
      .expect(404);
  });

  it('stores the description on create and keeps it when an update does not send it', async () => {
    const created = await request(app.http)
      .post('/v1/exercises')
      .set(auth(trainer.accessToken))
      .send({ name: 'Remada com elástico', description: '  Remada sentada com elástico.  ' })
      .expect(201);
    expect(created.body.description).toBe('Remada sentada com elástico.');
    const kept = await request(app.http)
      .put(`/v1/exercises/${created.body.id}`)
      .set(auth(trainer.accessToken))
      .send({ name: 'Remada com elástico (leve)' })
      .expect(200);
    expect(kept.body.description).toBe('Remada sentada com elástico.');
    const cleared = await request(app.http)
      .put(`/v1/exercises/${created.body.id}`)
      .set(auth(trainer.accessToken))
      .send({ name: 'Remada com elástico (leve)', description: null })
      .expect(200);
    expect(cleared.body.description).toBeNull();
    const tooLong = await request(app.http)
      .post('/v1/exercises')
      .set(auth(trainer.accessToken))
      .send({ name: 'Remada', description: 'x'.repeat(2001) })
      .expect(400);
    expect(tooLong.body.code).toBe('VALIDATION_FAILED');
    const platform = await request(app.http)
      .get('/v1/exercises?q=Abdominal%20com%20roda&scope=platform')
      .set(auth(trainer.accessToken))
      .expect(200);
    expect(platform.body.items[0].description).toMatch(/^Exercício de core/);
  });

  it('platform rows are read only for the tenant (403 points to the admin console)', async () => {
    const platform = await db.owner.exercise.findFirstOrThrow({ where: { tenantId: null } });
    const update = await request(app.http)
      .put(`/v1/exercises/${platform.id}`)
      .set(auth(trainer.accessToken))
      .send({ name: 'Renamed' })
      .expect(403);
    expect(update.body.code).toBe('FORBIDDEN');
    expect(update.body.detail).toMatch(/admin console/);
    await request(app.http)
      .delete(`/v1/exercises/${platform.id}`)
      .set(auth(trainer.accessToken))
      .expect(403);
  });

  it('delete deactivates a tenant row, hides it from the default list, and refuses a referenced row', async () => {
    const free = await request(app.http)
      .post('/v1/exercises')
      .set(auth(trainer.accessToken))
      .send({ name: 'Exercício livre' })
      .expect(201);
    await request(app.http)
      .delete(`/v1/exercises/${free.body.id}`)
      .set(auth(trainer.accessToken))
      .expect(204);
    const row = await db.owner.exercise.findUniqueOrThrow({ where: { id: free.body.id } });
    expect(row.active).toBe(false);
    const visible = await request(app.http)
      .get('/v1/exercises?scope=tenant&q=livre')
      .set(auth(trainer.accessToken))
      .expect(200);
    expect(visible.body.items).toEqual([]);
    const inactive = await request(app.http)
      .get('/v1/exercises?scope=tenant&q=livre&includeInactive=true')
      .set(auth(trainer.accessToken))
      .expect(200);
    expect(inactive.body.items.map((e: { id: string }) => e.id)).toEqual([free.body.id]);
    // A second delete is idempotent.
    await request(app.http)
      .delete(`/v1/exercises/${free.body.id}`)
      .set(auth(trainer.accessToken))
      .expect(204);

    const used = await request(app.http)
      .post('/v1/exercises')
      .set(auth(trainer.accessToken))
      .send({ name: 'Exercício usado' })
      .expect(201);
    const clientId = (await insertClient(db, trainer.tenantId, trainer.userId)).id;
    await request(app.http)
      .post(`/v1/clients/${clientId}/sheets`)
      .set(auth(trainer.accessToken))
      .send({
        name: 'Ficha',
        workouts: [
          {
            name: 'A',
            order: 0,
            items: [{ exerciseId: used.body.id, order: 0, sets: 3, reps: '10' }],
          },
        ],
      })
      .expect(201);
    const refused = await request(app.http)
      .delete(`/v1/exercises/${used.body.id}`)
      .set(auth(trainer.accessToken))
      .expect(409);
    expect(refused.body.code).toBe('CONFLICT');
  });

  it('exercise:read is required (a token without the permission gets 403)', async () => {
    const { TokenService } = await import('../../src/auth/token.service.js');
    const tokenService = app.app.get(TokenService);
    const support = await db.owner.role.findFirstOrThrow({
      where: { tenantId: null, key: SYSTEM_ROLES.PLATFORM_SUPPORT.key },
    });
    const signed = await tokenService.signAccessToken({
      sub: trainer.userId,
      tenantId: null,
      roleIds: [support.id],
    });
    const denied = await request(app.http).get('/v1/exercises').set(auth(signed.token)).expect(403);
    expect(denied.body.code).toBe('FORBIDDEN');
  });
});
