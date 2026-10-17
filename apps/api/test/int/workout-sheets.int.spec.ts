import { randomUUID } from 'node:crypto';
import { SYSTEM_ROLES } from '@personallife/authz';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createTestApp, createTestDatabase, insertClient, registerTrainer } from './harness';
import type { TestApp, TestDatabase, TrainerSession } from './harness';

interface SheetBody {
  id: string;
  status: 'DRAFT' | 'ACTIVE' | 'ARCHIVED';
  version: number;
  clientId: string;
  copiedFromId: string | null;
  activatedAt: string | null;
  archivedAt: string | null;
  workouts: {
    id: string;
    name: string;
    order: number;
    items: { id: string; exerciseId: string; order: number }[];
  }[];
}

describe('workout sheets (RN07 to RN12)', () => {
  let db: TestDatabase;
  let app: TestApp;
  let trainer: TrainerSession;
  let other: TrainerSession;
  let colleagueToken: string;
  let clientId: string;
  let exerciseIds: string[];
  const auth = (token: string) => ({ Authorization: `Bearer ${token}` });

  const draft = (name: string, workoutCount = 1) => ({
    name,
    goal: 'Hipertrofia',
    workouts: Array.from({ length: workoutCount }, (_, w) => ({
      name: `Treino ${String.fromCharCode(65 + w)}`,
      order: w,
      items: [
        {
          exerciseId: exerciseIds[w % exerciseIds.length]!,
          order: 0,
          sets: 3,
          reps: '8-12',
          load: '20kg',
          restSeconds: 60,
        },
        { exerciseId: exerciseIds[(w + 1) % exerciseIds.length]!, order: 1, sets: 4, reps: '10' },
      ],
    })),
  });

  const createDraft = async (
    client: string,
    name: string,
    workoutCount = 1,
  ): Promise<SheetBody> => {
    const response = await request(app.http)
      .post(`/v1/clients/${client}/sheets`)
      .set(auth(trainer.accessToken))
      .send(draft(name, workoutCount))
      .expect(201);
    return response.body as SheetBody;
  };

  const activate = (id: string, token = trainer.accessToken) =>
    request(app.http).post(`/v1/sheets/${id}/activate`).set(auth(token));

  const getSheet = async (id: string): Promise<SheetBody> =>
    (await request(app.http).get(`/v1/sheets/${id}`).set(auth(trainer.accessToken)).expect(200))
      .body as SheetBody;

  beforeAll(async () => {
    db = await createTestDatabase();
    app = await createTestApp(db);
    trainer = await registerTrainer(app.http, 'sheets');
    other = await registerTrainer(app.http, 'sheets-other');
    clientId = (await insertClient(db, trainer.tenantId, trainer.userId, { name: 'Ana' })).id;
    exerciseIds = (
      await db.owner.exercise.findMany({
        where: { tenantId: null },
        take: 3,
        orderBy: { name: 'asc' },
      })
    ).map((e) => e.id);
    // A second trainer of the same tenant with the TRAINER role only (no tenant-wide read).
    const colleague = await registerTrainer(app.http, 'sheets-colleague');
    const { TokenService } = await import('../../src/auth/token.service.js');
    const role = await db.owner.role.findFirstOrThrow({
      where: { tenantId: null, key: SYSTEM_ROLES.TRAINER.key },
    });
    colleagueToken = (
      await app.app.get(TokenService).signAccessToken({
        sub: colleague.userId,
        tenantId: trainer.tenantId,
        roleIds: [role.id],
      })
    ).token;
  });

  afterAll(async () => {
    await app.close();
    await db.drop();
  });

  it('creates a DRAFT with nested workouts and items, normalized orders and stable ids', async () => {
    const itemId = randomUUID();
    const workoutId = randomUUID();
    const response = await request(app.http)
      .post(`/v1/clients/${clientId}/sheets`)
      .set(auth(trainer.accessToken))
      .send({
        name: 'Base',
        validUntil: '2026-12-31',
        workouts: [
          { name: 'Treino B', order: 5, items: [] },
          {
            id: workoutId,
            name: 'Treino A',
            order: 1,
            items: [
              { exerciseId: exerciseIds[0], order: 9, sets: 3, reps: '10' },
              { id: itemId, exerciseId: exerciseIds[1], order: 2, sets: 3, reps: '10' },
            ],
          },
        ],
      })
      .expect(201);
    const sheet = response.body as SheetBody & { validUntil: string; trainerId: string };
    expect(sheet.status).toBe('DRAFT');
    expect(sheet.version).toBe(1);
    expect(sheet.validUntil).toBe('2026-12-31');
    expect(sheet.trainerId).toBe(trainer.userId);
    expect(sheet.workouts.map((w) => [w.name, w.order])).toEqual([
      ['Treino A', 0],
      ['Treino B', 1],
    ]);
    expect(sheet.workouts[0]!.id).toBe(workoutId);
    expect(sheet.workouts[0]!.items.map((i) => [i.exerciseId, i.order])).toEqual([
      [exerciseIds[1], 0],
      [exerciseIds[0], 1],
    ]);
    expect(sheet.workouts[0]!.items[0]!.id).toBe(itemId);
    const rows = await db.owner.workout.findMany({ where: { sheetId: sheet.id } });
    expect(rows.every((w) => w.tenantId === trainer.tenantId)).toBe(true);
  });

  it('refuses an unknown exercise id, a duplicated order, and an unknown client', async () => {
    const unknown = await request(app.http)
      .post(`/v1/clients/${clientId}/sheets`)
      .set(auth(trainer.accessToken))
      .send({
        name: 'Ruim',
        workouts: [
          {
            name: 'A',
            order: 0,
            items: [{ exerciseId: randomUUID(), order: 0, sets: 3, reps: '10' }],
          },
        ],
      })
      .expect(400);
    expect(unknown.body.code).toBe('VALIDATION_FAILED');
    expect(unknown.body.errors[0].message).toBe('Exercise not found');
    const duplicated = await request(app.http)
      .post(`/v1/clients/${clientId}/sheets`)
      .set(auth(trainer.accessToken))
      .send({
        name: 'Ruim',
        workouts: [
          { name: 'A', order: 0, items: [] },
          { name: 'B', order: 0, items: [] },
        ],
      })
      .expect(400);
    expect(duplicated.body.errors[0].path).toBe('workouts');
    await request(app.http)
      .post(`/v1/clients/${randomUUID()}/sheets`)
      .set(auth(trainer.accessToken))
      .send(draft('Ficha X'))
      .expect(404);
  });

  it('a tenant exercise of another tenant is not visible (400), the own one is', async () => {
    const foreign = await request(app.http)
      .post('/v1/exercises')
      .set(auth(other.accessToken))
      .send({ name: 'Exercício alheio' })
      .expect(201);
    const refused = await request(app.http)
      .post(`/v1/clients/${clientId}/sheets`)
      .set(auth(trainer.accessToken))
      .send({
        name: 'Ruim',
        workouts: [
          {
            name: 'A',
            order: 0,
            items: [{ exerciseId: foreign.body.id, order: 0, sets: 3, reps: '10' }],
          },
        ],
      })
      .expect(400);
    expect(refused.body.code).toBe('VALIDATION_FAILED');
    const own = await request(app.http)
      .post('/v1/exercises')
      .set(auth(trainer.accessToken))
      .send({ name: 'Exercício próprio' })
      .expect(201);
    await request(app.http)
      .post(`/v1/clients/${clientId}/sheets`)
      .set(auth(trainer.accessToken))
      .send({
        name: 'Boa',
        workouts: [
          {
            name: 'A',
            order: 0,
            items: [{ exerciseId: own.body.id, order: 0, sets: 3, reps: '10' }],
          },
        ],
      })
      .expect(201);
  });

  it('BDD 11.1: activating "Força" archives the active "Hipertrofia" in one operation', async () => {
    const client = (await insertClient(db, trainer.tenantId, trainer.userId, { name: 'Ana 2' })).id;
    const hipertrofia = await createDraft(client, 'Hipertrofia');
    const first = await activate(hipertrofia.id).expect(200);
    expect(first.body.status).toBe('ACTIVE');
    expect(first.body.activatedAt).toBeTypeOf('string');
    expect(first.body.version).toBe(2);

    const forca = await createDraft(client, 'Força');
    const second = await activate(forca.id).expect(200);
    expect(second.body.status).toBe('ACTIVE');
    const archived = await getSheet(hipertrofia.id);
    expect(archived.status).toBe('ARCHIVED');
    expect(archived.archivedAt).toBeTypeOf('string');

    const list = await request(app.http)
      .get(`/v1/clients/${client}/sheets`)
      .set(auth(trainer.accessToken))
      .expect(200);
    expect(list.body.items.map((s: { id: string; status: string }) => [s.id, s.status])).toEqual([
      [forca.id, 'ACTIVE'],
      [forca.id === list.body.items[1].id ? '' : hipertrofia.id, 'ARCHIVED'],
    ]);
    expect(list.body.items[0].workoutCount).toBe(1);
    const archivedOnly = await request(app.http)
      .get(`/v1/clients/${client}/sheets?status=ARCHIVED`)
      .set(auth(trainer.accessToken))
      .expect(200);
    expect(archivedOnly.body.items.map((s: { id: string }) => s.id)).toEqual([hipertrofia.id]);
    const activeOnly = await request(app.http)
      .get(`/v1/clients/${client}/sheets?status=ACTIVE`)
      .set(auth(trainer.accessToken))
      .expect(200);
    expect(activeOnly.body.items.map((s: { id: string }) => s.id)).toEqual([forca.id]);

    const audit = await db.owner.auditLog.findFirst({
      where: { tenantId: trainer.tenantId, action: 'sheet.activate', targetId: forca.id },
    });
    expect(audit?.reason).toBe(`archived:${hipertrofia.id}`);

    // Activating the active sheet again, or an archived one, is a 409.
    const again = await activate(forca.id).expect(409);
    expect(again.body.code).toBe('CONFLICT');
    const readOnly = await activate(hipertrofia.id).expect(409);
    expect(readOnly.body.code).toBe('SHEET_READ_ONLY');
  });

  it('refuses to activate a draft without workouts or with an empty workout (400)', async () => {
    const empty = await request(app.http)
      .post(`/v1/clients/${clientId}/sheets`)
      .set(auth(trainer.accessToken))
      .send({ name: 'Vazia' })
      .expect(201);
    const noWorkouts = await activate(empty.body.id).expect(400);
    expect(noWorkouts.body.errors[0].path).toBe('workouts');
    const emptyWorkout = await request(app.http)
      .post(`/v1/clients/${clientId}/sheets`)
      .set(auth(trainer.accessToken))
      .send({ name: 'Treino vazio', workouts: [{ name: 'A', order: 0, items: [] }] })
      .expect(201);
    const refused = await activate(emptyWorkout.body.id).expect(400);
    expect(refused.body.errors[0].path).toBe('workouts[0].items');
  });

  it('concurrent activation of two drafts ends with exactly one ACTIVE sheet', async () => {
    const client = (await insertClient(db, trainer.tenantId, trainer.userId, { name: 'Bia' })).id;
    const a = await createDraft(client, 'Ficha A');
    const b = await createDraft(client, 'Ficha B');
    const results = await Promise.all([activate(a.id), activate(b.id)]);
    for (const result of results) expect([200, 409]).toContain(result.status);
    const active = await db.owner.workoutSheet.findMany({
      where: { clientId: client, status: 'ACTIVE' },
    });
    expect(active).toHaveLength(1);
    const statuses = (
      await db.owner.workoutSheet.findMany({
        where: { clientId: client },
        orderBy: { name: 'asc' },
      })
    ).map((s) => s.status);
    expect(statuses.filter((s) => s === 'ACTIVE')).toHaveLength(1);
    expect(
      statuses.filter((s) => s === 'DRAFT').length +
        statuses.filter((s) => s === 'ARCHIVED').length,
    ).toBe(1);
  });

  it('PUT replaces the workouts with optimistic concurrency and keeps the item ids', async () => {
    const sheet = await createDraft(clientId, 'Editável', 2);
    const keptWorkout = sheet.workouts[1]!;
    const keptItem = keptWorkout.items[0]!;
    const updated = await request(app.http)
      .put(`/v1/sheets/${sheet.id}`)
      .set(auth(trainer.accessToken))
      .send({
        name: 'Editada',
        version: sheet.version,
        workouts: [
          {
            id: keptWorkout.id,
            name: 'Treino B renomeado',
            order: 0,
            items: [
              {
                id: keptItem.id,
                exerciseId: keptItem.exerciseId,
                order: 0,
                sets: 5,
                reps: '5',
                notes: 'pesado',
              },
            ],
          },
          {
            name: 'Treino C',
            order: 1,
            items: [{ exerciseId: exerciseIds[2], order: 0, sets: 2, reps: '15' }],
          },
        ],
      })
      .expect(200);
    const body = updated.body as SheetBody & { name: string };
    expect(body.name).toBe('Editada');
    expect(body.version).toBe(2);
    expect(body.workouts.map((w) => [w.name, w.order])).toEqual([
      ['Treino B renomeado', 0],
      ['Treino C', 1],
    ]);
    expect(body.workouts[0]!.id).toBe(keptWorkout.id);
    expect(body.workouts[0]!.items[0]!.id).toBe(keptItem.id);
    expect(body.workouts[0]!.items[0]).toMatchObject({ sets: 5, reps: '5', notes: 'pesado' });
    expect(await db.owner.workout.count({ where: { sheetId: sheet.id } })).toBe(2);

    const stale = await request(app.http)
      .put(`/v1/sheets/${sheet.id}`)
      .set(auth(trainer.accessToken))
      .send({ name: 'Velha', version: 1, workouts: [] })
      .expect(409);
    expect(stale.body.code).toBe('VERSION_CONFLICT');
    expect((await getSheet(sheet.id)).version).toBe(2);
  });

  it('PUT swaps the orders of two kept workouts without a unique key collision', async () => {
    const sheet = await createDraft(clientId, 'Troca', 2);
    const [a, b] = sheet.workouts;
    const swapped = await request(app.http)
      .put(`/v1/sheets/${sheet.id}`)
      .set(auth(trainer.accessToken))
      .send({
        name: 'Troca',
        version: sheet.version,
        workouts: [
          {
            id: b!.id,
            name: b!.name,
            order: 0,
            items: b!.items.map((i) => ({
              id: i.id,
              exerciseId: i.exerciseId,
              order: i.order,
              sets: 3,
              reps: '10',
            })),
          },
          {
            id: a!.id,
            name: a!.name,
            order: 1,
            items: a!.items.map((i) => ({
              id: i.id,
              exerciseId: i.exerciseId,
              order: i.order,
              sets: 3,
              reps: '10',
            })),
          },
        ],
      })
      .expect(200);
    expect((swapped.body as SheetBody).workouts.map((w) => w.id)).toEqual([b!.id, a!.id]);
  });

  it('an ACTIVE sheet accepts a PUT; an ARCHIVED sheet is read only (RN11)', async () => {
    const client = (await insertClient(db, trainer.tenantId, trainer.userId, { name: 'Caio' })).id;
    const first = await createDraft(client, 'Primeira');
    await activate(first.id).expect(200);
    const active = await getSheet(first.id);
    await request(app.http)
      .put(`/v1/sheets/${first.id}`)
      .set(auth(trainer.accessToken))
      .send({ ...draft('Primeira editada'), version: active.version })
      .expect(200);
    const second = await createDraft(client, 'Segunda');
    await activate(second.id).expect(200);
    const archived = await getSheet(first.id);
    expect(archived.status).toBe('ARCHIVED');
    const refused = await request(app.http)
      .put(`/v1/sheets/${first.id}`)
      .set(auth(trainer.accessToken))
      .send({ ...draft('Nope'), version: archived.version })
      .expect(409);
    expect(refused.body.code).toBe('SHEET_READ_ONLY');
    const noDelete = await request(app.http)
      .delete(`/v1/sheets/${first.id}`)
      .set(auth(trainer.accessToken))
      .expect(409);
    expect(noDelete.body.code).toBe('SHEET_READ_ONLY');
  });

  it('archive leaves the client without an active sheet (RN18 empty state)', async () => {
    const client = (await insertClient(db, trainer.tenantId, trainer.userId, { name: 'Dani' })).id;
    const sheet = await createDraft(client, 'Única');
    const notActive = await request(app.http)
      .post(`/v1/sheets/${sheet.id}/archive`)
      .set(auth(trainer.accessToken))
      .expect(409);
    expect(notActive.body.code).toBe('SHEET_NOT_ACTIVE');
    await activate(sheet.id).expect(200);
    const archived = await request(app.http)
      .post(`/v1/sheets/${sheet.id}/archive`)
      .set(auth(trainer.accessToken))
      .expect(200);
    expect(archived.body.status).toBe('ARCHIVED');
    expect(archived.body.archivedAt).toBeTypeOf('string');
    const list = await request(app.http)
      .get(`/v1/clients/${client}/sheets?status=ACTIVE`)
      .set(auth(trainer.accessToken))
      .expect(200);
    expect(list.body.items).toEqual([]);
    const again = await request(app.http)
      .post(`/v1/sheets/${sheet.id}/archive`)
      .set(auth(trainer.accessToken))
      .expect(409);
    expect(again.body.code).toBe('SHEET_READ_ONLY');
  });

  it('duplicate copies the sheet as an independent DRAFT for another client of the tenant (RN12)', async () => {
    const source = await createDraft(clientId, 'Modelo', 2);
    await activate(source.id).expect(200);
    const target = (await insertClient(db, trainer.tenantId, trainer.userId, { name: 'Eva' })).id;
    const copy = await request(app.http)
      .post(`/v1/sheets/${source.id}/duplicate?clientId=${target}`)
      .set(auth(trainer.accessToken))
      .expect(201);
    const body = copy.body as SheetBody & { name: string };
    expect(body).toMatchObject({
      status: 'DRAFT',
      clientId: target,
      copiedFromId: source.id,
      name: 'Modelo',
      version: 1,
    });
    expect(body.workouts).toHaveLength(2);
    expect(body.workouts.map((w) => w.id)).not.toContain(source.workouts[0]!.id);
    expect(body.workouts[0]!.items.map((i) => i.exerciseId)).toEqual(
      source.workouts[0]!.items.map((i) => i.exerciseId),
    );
    expect(body.workouts[0]!.items[0]!.id).not.toBe(source.workouts[0]!.items[0]!.id);
    // The source stays active and unchanged.
    expect((await getSheet(source.id)).status).toBe('ACTIVE');
    // Same client by default.
    const sameClient = await request(app.http)
      .post(`/v1/sheets/${source.id}/duplicate`)
      .set(auth(trainer.accessToken))
      .expect(201);
    expect(sameClient.body.clientId).toBe(clientId);
    // A client of another tenant is not found.
    const foreignClient = (await insertClient(db, other.tenantId, other.userId)).id;
    await request(app.http)
      .post(`/v1/sheets/${source.id}/duplicate?clientId=${foreignClient}`)
      .set(auth(trainer.accessToken))
      .expect(404);
  });

  it('DELETE removes a DRAFT and refuses an ACTIVE sheet', async () => {
    const sheet = await createDraft(clientId, 'Descartável');
    await request(app.http)
      .delete(`/v1/sheets/${sheet.id}`)
      .set(auth(trainer.accessToken))
      .expect(204);
    await request(app.http)
      .get(`/v1/sheets/${sheet.id}`)
      .set(auth(trainer.accessToken))
      .expect(404);
    expect(await db.owner.workout.count({ where: { sheetId: sheet.id } })).toBe(0);
    const client = (await insertClient(db, trainer.tenantId, trainer.userId, { name: 'Fabi' })).id;
    const active = await createDraft(client, 'Ativa');
    await activate(active.id).expect(200);
    const refused = await request(app.http)
      .delete(`/v1/sheets/${active.id}`)
      .set(auth(trainer.accessToken))
      .expect(409);
    expect(refused.body.code).toBe('CONFLICT');
  });

  it('GET /sheets/:id/full returns the referenced exercises; GET /sheets lists the own sheets', async () => {
    const sheet = await createDraft(clientId, 'Completa', 2);
    const full = await request(app.http)
      .get(`/v1/sheets/${sheet.id}/full`)
      .set(auth(trainer.accessToken))
      .expect(200);
    const referenced = new Set(sheet.workouts.flatMap((w) => w.items.map((i) => i.exerciseId)));
    expect(new Set(full.body.exercises.map((e: { id: string }) => e.id))).toEqual(referenced);
    expect(full.body.exercises[0]).toHaveProperty('instructions');

    const all = await request(app.http)
      .get('/v1/sheets?limit=100')
      .set(auth(trainer.accessToken))
      .expect(200);
    expect(all.body.items.map((s: { id: string }) => s.id)).toContain(sheet.id);
    const byClient = await request(app.http)
      .get(`/v1/sheets?clientId=${clientId}&status=DRAFT`)
      .set(auth(trainer.accessToken))
      .expect(200);
    expect(
      byClient.body.items.every(
        (s: { clientId: string; status: string }) =>
          s.clientId === clientId && s.status === 'DRAFT',
      ),
    ).toBe(true);
    const colleague = await request(app.http)
      .get('/v1/sheets?limit=100')
      .set(auth(colleagueToken))
      .expect(200);
    expect(colleague.body.items).toEqual([]);
  });

  it('cross-tenant access is 404 and a colleague without ownership is 403', async () => {
    const sheet = await createDraft(clientId, 'Privada');
    for (const path of [
      `/v1/sheets/${sheet.id}`,
      `/v1/sheets/${sheet.id}/full`,
      `/v1/clients/${clientId}/sheets`,
    ]) {
      const response = await request(app.http).get(path).set(auth(other.accessToken)).expect(404);
      expect(response.body.code).toBe('NOT_FOUND');
    }
    await activate(sheet.id, other.accessToken).expect(404);
    await request(app.http)
      .put(`/v1/sheets/${sheet.id}`)
      .set(auth(other.accessToken))
      .send({ ...draft('Ficha X'), version: 1 })
      .expect(404);

    const read = await request(app.http)
      .get(`/v1/sheets/${sheet.id}`)
      .set(auth(colleagueToken))
      .expect(403);
    expect(read.body.code).toBe('FORBIDDEN');
    await request(app.http)
      .get(`/v1/clients/${clientId}/sheets`)
      .set(auth(colleagueToken))
      .expect(403);
    await request(app.http)
      .post(`/v1/clients/${clientId}/sheets`)
      .set(auth(colleagueToken))
      .send(draft('Ficha X'))
      .expect(403);
    await activate(sheet.id, colleagueToken).expect(403);
    await request(app.http).delete(`/v1/sheets/${sheet.id}`).set(auth(colleagueToken)).expect(403);
    await request(app.http)
      .post(`/v1/sheets/${sheet.id}/duplicate`)
      .set(auth(colleagueToken))
      .expect(403);
  });

  it('list pagination: the active sheet comes first, then newest first with a cursor', async () => {
    const client = (await insertClient(db, trainer.tenantId, trainer.userId, { name: 'Gui' })).id;
    const ids: string[] = [];
    for (let i = 0; i < 4; i += 1) ids.push((await createDraft(client, `Ficha ${i}`)).id);
    await activate(ids[0]!).expect(200);
    const first = await request(app.http)
      .get(`/v1/clients/${client}/sheets?limit=2`)
      .set(auth(trainer.accessToken))
      .expect(200);
    expect(first.body.items.map((s: { id: string }) => s.id)).toEqual([ids[0], ids[3], ids[2]]);
    expect(first.body.nextCursor).toBeTypeOf('string');
    const second = await request(app.http)
      .get(
        `/v1/clients/${client}/sheets?limit=2&cursor=${encodeURIComponent(first.body.nextCursor)}`,
      )
      .set(auth(trainer.accessToken))
      .expect(200);
    expect(second.body.items.map((s: { id: string }) => s.id)).toEqual([ids[1]]);
    expect(second.body.nextCursor).toBeNull();
  });
});
