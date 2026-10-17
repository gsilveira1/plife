import { randomUUID } from 'node:crypto';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createTestApp, createTestDatabase, insertClient, registerTrainer } from './harness';
import type { TestApp, TestDatabase, TrainerSession } from './harness';

const PIN = '123456';
const TERMS = '2026-10';

interface SheetFixture {
  id: string;
  workouts: { id: string; name: string; exerciseIds: string[] }[];
}

interface LinkSession {
  token: string;
  session: string;
}

describe('training logs (phases 4 and 5)', () => {
  let db: TestDatabase;
  let app: TestApp;
  let trainer: TrainerSession;
  let exerciseA: string;
  let exerciseB: string;

  const auth = (token: string) => ({ Authorization: `Bearer ${token}` });
  const tokenOf = (url: string): string => url.split('/l/')[1]!;
  const minutesAgo = (minutes: number) => new Date(Date.now() - minutes * 60_000);

  async function insertSheet(
    clientId: string,
    options: {
      status?: 'DRAFT' | 'ACTIVE' | 'ARCHIVED';
      activatedAt?: Date | null;
      archivedAt?: Date | null;
      workoutNames?: string[];
    } = {},
  ): Promise<SheetFixture> {
    const names = options.workoutNames ?? ['Treino A', 'Treino B'];
    const row = await db.owner.workoutSheet.create({
      data: {
        tenantId: trainer.tenantId,
        clientId,
        trainerId: trainer.userId,
        name: 'Hipertrofia',
        status: options.status ?? 'ACTIVE',
        activatedAt: options.activatedAt === undefined ? minutesAgo(60) : options.activatedAt,
        archivedAt: options.archivedAt ?? null,
        workouts: {
          create: names.map((name, order) => ({
            tenantId: trainer.tenantId,
            name,
            order,
            items: {
              create: [
                {
                  tenantId: trainer.tenantId,
                  exerciseId: exerciseA,
                  order: 0,
                  sets: 3,
                  reps: '8-12',
                  load: '20kg',
                  restSeconds: 60,
                },
                {
                  tenantId: trainer.tenantId,
                  exerciseId: exerciseB,
                  order: 1,
                  sets: 2,
                  reps: '10',
                },
              ],
            },
          })),
        },
      },
      include: { workouts: { orderBy: { order: 'asc' }, include: { items: true } } },
    });
    return {
      id: row.id,
      workouts: row.workouts.map((w) => ({
        id: w.id,
        name: w.name,
        exerciseIds: w.items.map((i) => i.exerciseId),
      })),
    };
  }

  /** Creates the CLIENT link, sets the PIN, unlocks, and accepts the consent (RN14, RN20). */
  async function openLink(clientId: string): Promise<LinkSession> {
    const created = await request(app.http)
      .post(`/v1/clients/${clientId}/link`)
      .set(auth(trainer.accessToken))
      .expect(201);
    const token = tokenOf(created.body.url);
    await request(app.http)
      .put(`/v1/clients/${clientId}/pin`)
      .set(auth(trainer.accessToken))
      .send({ pin: PIN })
      .expect(204);
    const unlocked = await request(app.http)
      .post('/v1/link/unlock')
      .send({ token, pin: PIN })
      .expect(200);
    const session: string = unlocked.body.sessionToken;
    if (unlocked.body.consentRequired) {
      await request(app.http)
        .post('/v1/link/consent')
        .set(auth(session))
        .send({ accepted: true, termsVersion: TERMS, healthDataConsent: true })
        .expect(204);
    }
    return { token, session };
  }

  function startBody(sheet: SheetFixture, workoutIndex: number, startedAt: Date = minutesAgo(30)) {
    return {
      id: randomUUID(),
      sheetId: sheet.id,
      workoutId: sheet.workouts[workoutIndex]!.id,
      startedAt: startedAt.toISOString(),
    };
  }

  function setsOf(exerciseIds: string[], count = 2) {
    return Array.from({ length: count }, (_, i) => ({
      id: randomUUID(),
      exerciseId: exerciseIds[i % exerciseIds.length]!,
      setNumber: i + 1,
      reps: 10,
      loadKg: 20 + i * 2.5,
      loggedAt: new Date().toISOString(),
    }));
  }

  beforeAll(async () => {
    db = await createTestDatabase();
    app = await createTestApp(db);
    trainer = await registerTrainer(app.http, 'logs');
    const a = await db.owner.exercise.create({
      data: { tenantId: trainer.tenantId, name: 'Supino reto' },
    });
    const b = await db.owner.exercise.create({
      data: { tenantId: trainer.tenantId, name: 'Agachamento' },
    });
    exerciseA = a.id;
    exerciseB = b.id;
  });

  afterAll(async () => {
    await app.close();
    await db.drop();
  });

  it('client flow: sheet, start, append twice without duplicates, finish, history, rotation A -> B -> A', async () => {
    const clientId = (await insertClient(db, trainer.tenantId, trainer.userId)).id;
    const sheet = await insertSheet(clientId);
    const link = await openLink(clientId);

    const first = await request(app.http).get('/v1/link/sheet').set(auth(link.session)).expect(200);
    expect(first.headers['cache-control']).toBe('no-store');
    expect(first.body.sheet.id).toBe(sheet.id);
    expect(first.body.sheet.workouts).toHaveLength(2);
    expect(first.body.sheet.exercises.map((e: { name: string }) => e.name).sort()).toEqual([
      'Agachamento',
      'Supino reto',
    ]);
    expect(first.body.nextWorkoutId).toBe(sheet.workouts[0]!.id);
    expect(first.body.openSession).toBeNull();
    expect(first.body.recentSessions).toEqual([]);
    expect(first.body.entitlements).toEqual({
      POSTURE_ASSESSMENT: false,
      SKINFOLD_ASSESSMENT: false,
    });

    const start = startBody(sheet, 0);
    const started = await request(app.http)
      .post('/v1/link/sessions')
      .set(auth(link.session))
      .send(start)
      .expect(201);
    expect(started.body).toMatchObject({
      id: start.id,
      clientId,
      sheetId: sheet.id,
      workoutId: start.workoutId,
      workoutName: 'Treino A',
      recordedBy: 'CLIENT_LINK',
      mode: 'SELF_GUIDED',
      finishedAt: null,
      sets: [],
    });
    const again = await request(app.http)
      .post('/v1/link/sessions')
      .set(auth(link.session))
      .send(start)
      .expect(200);
    expect(again.body.id).toBe(start.id);
    expect(await db.owner.trainingSession.count({ where: { clientId } })).toBe(1);

    const sets = setsOf(sheet.workouts[0]!.exerciseIds, 3);
    const appended = await request(app.http)
      .post(`/v1/link/sessions/${start.id}/sets`)
      .set(auth(link.session))
      .send({ sets })
      .expect(200);
    expect(appended.body.sets).toHaveLength(3);
    expect(appended.body.sets[1]).toMatchObject({
      setNumber: 2,
      reps: 10,
      loadKg: 22.5,
      done: true,
    });
    const replay = await request(app.http)
      .post(`/v1/link/sessions/${start.id}/sets`)
      .set(auth(link.session))
      .send({ sets: sets.map((s) => ({ ...s, reps: 99 })) })
      .expect(200);
    expect(replay.body.sets).toHaveLength(3);
    // RN22: the first write wins; a repeated id never overwrites.
    expect(replay.body.sets.every((s: { reps: number }) => s.reps === 10)).toBe(true);
    expect(await db.owner.setLog.count({ where: { sessionId: start.id } })).toBe(3);

    const unknownExercise = await request(app.http)
      .post(`/v1/link/sessions/${start.id}/sets`)
      .set(auth(link.session))
      .send({ sets: [{ ...sets[0]!, id: randomUUID(), exerciseId: randomUUID() }] })
      .expect(400);
    expect(unknownExercise.body.code).toBe('VALIDATION_FAILED');

    const withOpen = await request(app.http)
      .get('/v1/link/sheet')
      .set(auth(link.session))
      .expect(200);
    expect(withOpen.body.openSession).toMatchObject({
      id: start.id,
      workoutName: 'Treino A',
      setCount: 3,
      finishedAt: null,
    });

    const finishedAt = new Date().toISOString();
    const finished = await request(app.http)
      .patch(`/v1/link/sessions/${start.id}`)
      .set(auth(link.session))
      .send({ finishedAt, perceivedEffort: 7 })
      .expect(200);
    expect(finished.body.finishedAt).toBe(finishedAt);
    expect(finished.body.perceivedEffort).toBe(7);
    await request(app.http)
      .patch(`/v1/link/sessions/${start.id}`)
      .set(auth(link.session))
      .send({ finishedAt, perceivedEffort: 7 })
      .expect(200);
    const differentTime = await request(app.http)
      .patch(`/v1/link/sessions/${start.id}`)
      .set(auth(link.session))
      .send({ finishedAt: new Date(Date.now() + 1000).toISOString() })
      .expect(409);
    expect(differentTime.body.code).toBe('CONFLICT');
    const closed = await request(app.http)
      .post(`/v1/link/sessions/${start.id}/sets`)
      .set(auth(link.session))
      .send({ sets: setsOf(sheet.workouts[0]!.exerciseIds, 1) })
      .expect(409);
    expect(closed.body.code).toBe('CONFLICT');

    const history = await request(app.http)
      .get('/v1/link/history')
      .set(auth(link.session))
      .expect(200);
    expect(history.body.items).toHaveLength(1);
    expect(history.body.items[0]).toMatchObject({ id: start.id, workoutName: 'Treino A' });
    expect(history.body.items[0].sets).toHaveLength(3);
    expect(history.body.nextCursor).toBeNull();

    const afterA = await request(app.http)
      .get('/v1/link/sheet')
      .set(auth(link.session))
      .expect(200);
    expect(afterA.body.nextWorkoutId).toBe(sheet.workouts[1]!.id);
    expect(afterA.body.openSession).toBeNull();
    expect(afterA.body.recentSessions).toHaveLength(1);

    const startB = { ...startBody(sheet, 1, minutesAgo(5)), finishedAt: new Date().toISOString() };
    await request(app.http)
      .post('/v1/link/sessions')
      .set(auth(link.session))
      .send(startB)
      .expect(201);
    const afterB = await request(app.http)
      .get('/v1/link/sheet')
      .set(auth(link.session))
      .expect(200);
    expect(afterB.body.nextWorkoutId).toBe(sheet.workouts[0]!.id);

    const page1 = await request(app.http)
      .get('/v1/link/history?limit=1')
      .set(auth(link.session))
      .expect(200);
    expect(page1.body.items[0].id).toBe(startB.id);
    expect(page1.body.nextCursor).not.toBeNull();
    const page2 = await request(app.http)
      .get(`/v1/link/history?limit=1&cursor=${encodeURIComponent(page1.body.nextCursor)}`)
      .set(auth(link.session))
      .expect(200);
    expect(page2.body.items[0].id).toBe(start.id);
    expect(page2.body.nextCursor).toBeNull();
    const badCursor = await request(app.http)
      .get('/v1/link/history?cursor=zzz')
      .set(auth(link.session))
      .expect(400);
    expect(badCursor.body.code).toBe('VALIDATION_FAILED');
  });

  it('A13: a set sent while a finish is not committed is refused after the finish commits', async () => {
    const clientId = (await insertClient(db, trainer.tenantId, trainer.userId)).id;
    const sheet = await insertSheet(clientId);
    const link = await openLink(clientId);
    const start = startBody(sheet, 0);
    await request(app.http)
      .post('/v1/link/sessions')
      .set(auth(link.session))
      .send(start)
      .expect(201);

    // A concurrent finish: the row is updated and the transaction is not committed yet.
    const finisher = await db.ownerPool.connect();
    try {
      await finisher.query('BEGIN');
      await finisher.query(
        'UPDATE "training_sessions" SET "finishedAt" = now() WHERE "id" = $1::uuid',
        [start.id],
      );
      const append = request(app.http)
        .post(`/v1/link/sessions/${start.id}/sets`)
        .set(auth(link.session))
        .send({ sets: setsOf(sheet.workouts[0]!.exerciseIds, 2) })
        .then((response) => response);
      await new Promise((resolve) => setTimeout(resolve, 500));
      await finisher.query('COMMIT');
      const response = await append;
      expect(response.status).toBe(409);
    } finally {
      finisher.release();
    }
    expect(await db.owner.setLog.count({ where: { sessionId: start.id } })).toBe(0);
  });

  it('replays an Idempotency-Key and refuses the key with a different payload', async () => {
    const clientId = (await insertClient(db, trainer.tenantId, trainer.userId)).id;
    const sheet = await insertSheet(clientId);
    const link = await openLink(clientId);
    const key = randomUUID();
    const body = startBody(sheet, 0);
    const first = await request(app.http)
      .post('/v1/link/sessions')
      .set(auth(link.session))
      .set('Idempotency-Key', key)
      .send(body)
      .expect(201);
    expect(first.headers['idempotency-replayed']).toBe('false');
    const replay = await request(app.http)
      .post('/v1/link/sessions')
      .set(auth(link.session))
      .set('Idempotency-Key', key)
      .send(body)
      .expect(201);
    expect(replay.headers['idempotency-replayed']).toBe('true');
    expect(replay.body.id).toBe(body.id);
    const reused = await request(app.http)
      .post('/v1/link/sessions')
      .set(auth(link.session))
      .set('Idempotency-Key', key)
      .send({ ...body, id: randomUUID() })
      .expect(422);
    expect(reused.body.code).toBe('IDEMPOTENCY_KEY_REUSED');
    expect(await db.owner.trainingSession.count({ where: { clientId } })).toBe(1);
  });

  it('accepts a session started before the archive of its sheet and refuses one started after (section 6.3)', async () => {
    const clientId = (await insertClient(db, trainer.tenantId, trainer.userId)).id;
    const archivedAt = minutesAgo(10);
    const old = await insertSheet(clientId, {
      status: 'ARCHIVED',
      activatedAt: minutesAgo(120),
      archivedAt,
    });
    const current = await insertSheet(clientId);
    const draft = await insertSheet(clientId, { status: 'DRAFT', activatedAt: null });
    const link = await openLink(clientId);

    const sheetNow = await request(app.http)
      .get('/v1/link/sheet')
      .set(auth(link.session))
      .expect(200);
    expect(sheetNow.body.sheet.id).toBe(current.id);

    await request(app.http)
      .post('/v1/link/sessions')
      .set(auth(link.session))
      .send(startBody(old, 0, minutesAgo(30)))
      .expect(201);
    const late = await request(app.http)
      .post('/v1/link/sessions')
      .set(auth(link.session))
      .send(startBody(old, 0, minutesAgo(5)))
      .expect(409);
    expect(late.body.code).toBe('SHEET_NOT_ACTIVE');
    const onDraft = await request(app.http)
      .post('/v1/link/sessions')
      .set(auth(link.session))
      .send(startBody(draft, 0))
      .expect(409);
    expect(onDraft.body.code).toBe('SHEET_NOT_ACTIVE');
    const wrongWorkout = await request(app.http)
      .post('/v1/link/sessions')
      .set(auth(link.session))
      .send({ ...startBody(current, 0), workoutId: old.workouts[0]!.id })
      .expect(400);
    expect(wrongWorkout.body.code).toBe('VALIDATION_FAILED');
    await request(app.http)
      .post('/v1/link/sessions')
      .set(auth(link.session))
      .send(startBody(current, 1))
      .expect(201);
  });

  it('RN25: a CONSULTORIA client refuses the trainer session and the IN_PERSON mode; the modality at the start decides', async () => {
    const clientId = (
      await insertClient(db, trainer.tenantId, trainer.userId, { modality: 'CONSULTORIA' })
    ).id;
    const changedAt = minutesAgo(20);
    await db.owner.clientModalityChange.create({
      data: {
        tenantId: trainer.tenantId,
        clientId,
        from: 'PRESENCIAL',
        to: 'CONSULTORIA',
        changedBy: trainer.userId,
        changedAt,
      },
    });
    const sheet = await insertSheet(clientId);
    const link = await openLink(clientId);

    const trainerNow = await request(app.http)
      .post(`/v1/clients/${clientId}/sessions`)
      .set(auth(trainer.accessToken))
      .send(startBody(sheet, 0, minutesAgo(5)))
      .expect(409);
    expect(trainerNow.body.code).toBe('MODALITY_MODE_MISMATCH');
    const inPerson = await request(app.http)
      .post('/v1/link/sessions')
      .set(auth(link.session))
      .send({ ...startBody(sheet, 0, minutesAgo(5)), mode: 'IN_PERSON' })
      .expect(409);
    expect(inPerson.body.code).toBe('MODALITY_MODE_MISMATCH');
    await request(app.http)
      .post('/v1/link/sessions')
      .set(auth(link.session))
      .send(startBody(sheet, 0, minutesAgo(5)))
      .expect(201);
    // Started while the client was still PRESENCIAL (an offline record sent later).
    const before = await request(app.http)
      .post(`/v1/clients/${clientId}/sessions`)
      .set(auth(trainer.accessToken))
      .send(startBody(sheet, 0, minutesAgo(40)))
      .expect(201);
    expect(before.body).toMatchObject({ recordedBy: 'TRAINER', mode: 'IN_PERSON' });
  });

  it('trainer: in-person session with sets and finish in one call, list with filters, progress numbers', async () => {
    const clientId = (await insertClient(db, trainer.tenantId, trainer.userId)).id;
    const sheet = await insertSheet(clientId);
    const workout = sheet.workouts[0]!;
    const session1 = {
      ...startBody(sheet, 0, minutesAgo(48 * 60)),
      finishedAt: minutesAgo(47 * 60).toISOString(),
      perceivedEffort: 6,
      sets: [
        {
          id: randomUUID(),
          exerciseId: exerciseA,
          setNumber: 1,
          reps: 10,
          loadKg: 20,
          loggedAt: minutesAgo(47 * 60 + 30).toISOString(),
        },
        {
          id: randomUUID(),
          exerciseId: exerciseA,
          setNumber: 2,
          reps: 8,
          loadKg: 22.5,
          loggedAt: minutesAgo(47 * 60 + 20).toISOString(),
        },
        {
          id: randomUUID(),
          exerciseId: exerciseB,
          setNumber: 1,
          reps: 12,
          loadKg: 40,
          loggedAt: minutesAgo(47 * 60 + 10).toISOString(),
        },
      ],
    };
    const created = await request(app.http)
      .post(`/v1/clients/${clientId}/sessions`)
      .set(auth(trainer.accessToken))
      .set('Idempotency-Key', session1.id)
      .send(session1)
      .expect(201);
    expect(created.body).toMatchObject({
      recordedBy: 'TRAINER',
      mode: 'IN_PERSON',
      perceivedEffort: 6,
      workoutName: 'Treino A',
    });
    expect(created.body.sets).toHaveLength(3);
    await request(app.http)
      .post(`/v1/clients/${clientId}/sessions`)
      .set(auth(trainer.accessToken))
      .send(session1)
      .expect(200);

    const session2 = {
      ...startBody(sheet, 0, minutesAgo(60)),
      finishedAt: minutesAgo(10).toISOString(),
      sets: [
        {
          id: randomUUID(),
          exerciseId: exerciseA,
          setNumber: 1,
          reps: 10,
          loadKg: 25,
          loggedAt: minutesAgo(50).toISOString(),
        },
        {
          id: randomUUID(),
          exerciseId: exerciseA,
          setNumber: 2,
          reps: 10,
          loadKg: 25,
          done: false,
          loggedAt: minutesAgo(45).toISOString(),
        },
      ],
    };
    await request(app.http)
      .post(`/v1/clients/${clientId}/sessions`)
      .set(auth(trainer.accessToken))
      .send(session2)
      .expect(201);
    // An open session does not count in the progress.
    await request(app.http)
      .post(`/v1/clients/${clientId}/sessions`)
      .set(auth(trainer.accessToken))
      .send({
        ...startBody(sheet, 0, minutesAgo(3)),
        sets: [
          {
            id: randomUUID(),
            exerciseId: exerciseA,
            setNumber: 1,
            reps: 5,
            loadKg: 100,
            loggedAt: new Date().toISOString(),
          },
        ],
      })
      .expect(201);

    const list = await request(app.http)
      .get(`/v1/clients/${clientId}/sessions?sheetId=${sheet.id}&limit=2`)
      .set(auth(trainer.accessToken))
      .expect(200);
    expect(list.body.items).toHaveLength(2);
    expect(list.body.nextCursor).not.toBeNull();
    const filtered = await request(app.http)
      .get(
        `/v1/clients/${clientId}/sessions?from=${encodeURIComponent(minutesAgo(90).toISOString())}&to=${encodeURIComponent(minutesAgo(5).toISOString())}`,
      )
      .set(auth(trainer.accessToken))
      .expect(200);
    expect(filtered.body.items.map((s: { id: string }) => s.id)).toEqual([session2.id]);
    const otherSheet = await request(app.http)
      .get(`/v1/clients/${clientId}/sessions?sheetId=${randomUUID()}`)
      .set(auth(trainer.accessToken))
      .expect(200);
    expect(otherSheet.body.items).toEqual([]);

    const progress = await request(app.http)
      .get(`/v1/clients/${clientId}/progress?exerciseId=${exerciseA}`)
      .set(auth(trainer.accessToken))
      .expect(200);
    expect(progress.body.exerciseId).toBe(exerciseA);
    expect(progress.body.points).toEqual([
      {
        sessionId: session1.id,
        date: session1.finishedAt,
        maxLoadKg: 22.5,
        totalVolumeKg: 380,
        totalReps: 18,
        sets: 2,
      },
      {
        sessionId: session2.id,
        date: session2.finishedAt,
        maxLoadKg: 25,
        totalVolumeKg: 250,
        totalReps: 10,
        sets: 1,
      },
    ]);
    const windowed = await request(app.http)
      .get(
        `/v1/clients/${clientId}/progress?exerciseId=${exerciseA}&from=${encodeURIComponent(minutesAgo(120).toISOString())}`,
      )
      .set(auth(trainer.accessToken))
      .expect(200);
    expect(windowed.body.points.map((p: { sessionId: string }) => p.sessionId)).toEqual([
      session2.id,
    ]);
    expect(workout.exerciseIds).toContain(exerciseA);
  });

  it('dashboard: counts of the trainer, plan limit from the platform config, inactive clients', async () => {
    const other = await registerTrainer(app.http, 'dash');
    const active1 = (await insertClient(db, other.tenantId, other.userId, { name: 'Ativa' })).id;
    const active2 = (await insertClient(db, other.tenantId, other.userId, { name: 'Sem ficha' }))
      .id;
    const active3 = (await insertClient(db, other.tenantId, other.userId, { name: 'Parada' })).id;
    await insertClient(db, other.tenantId, other.userId, { name: 'Inativa', status: 'INACTIVE' });
    const previousTrainer = trainer;
    trainer = other;
    try {
      const sheet1 = await insertSheet(active1);
      const sheet3 = await insertSheet(active3);
      await db.owner.trainingSession.create({
        data: {
          id: randomUUID(),
          tenantId: other.tenantId,
          clientId: active1,
          sheetId: sheet1.id,
          workoutId: sheet1.workouts[0]!.id,
          startedAt: minutesAgo(60),
          finishedAt: minutesAgo(10),
          recordedBy: 'TRAINER',
          recordedById: other.userId,
          mode: 'IN_PERSON',
        },
      });
      await db.owner.trainingSession.create({
        data: {
          id: randomUUID(),
          tenantId: other.tenantId,
          clientId: active3,
          sheetId: sheet3.id,
          workoutId: sheet3.workouts[0]!.id,
          startedAt: minutesAgo(20 * 24 * 60),
          finishedAt: minutesAgo(20 * 24 * 60 - 50),
          recordedBy: 'TRAINER',
          recordedById: other.userId,
          mode: 'IN_PERSON',
        },
      });
      const template = await db.owner.anamnesisTemplate.findFirstOrThrow({
        where: { tenantId: null },
      });
      await db.owner.anamnesis.create({
        data: {
          tenantId: other.tenantId,
          clientId: active2,
          templateId: template.id,
          templateVersion: template.version,
          modalityAtRequest: 'PRESENCIAL',
          requestedById: other.userId,
          expiresAt: new Date(Date.now() + 7 * 24 * 60 * 60 * 1000),
        },
      });
    } finally {
      trainer = previousTrainer;
    }

    const dashboard = await request(app.http)
      .get('/v1/dashboard')
      .set(auth(other.accessToken))
      .expect(200);
    expect(dashboard.body).toMatchObject({
      activeClients: 3,
      inactiveClients: 1,
      planLimit: 5,
      sessionsLast7Days: 1,
      pendingAnamneses: 1,
      clientsWithoutActiveSheet: 1,
    });
    expect(dashboard.body.clientsInactiveFor14Days.map((c: { name: string }) => c.name)).toEqual([
      'Sem ficha',
      'Parada',
    ]);
    expect(dashboard.body.clientsInactiveFor14Days[0].lastSessionAt).toBeNull();
    expect(dashboard.body.clientsInactiveFor14Days[1].clientId).toBe(active3);
  });

  it('dashboard: a tenant with more clients than the bind parameter limit gets its numbers (A9)', async () => {
    const big = await registerTrainer(app.http, 'dash-big');
    // 70 000 ids in one `IN` list are more than the 65 535 bind parameters of PostgreSQL.
    await db.ownerPool.query(
      `INSERT INTO "clients" ("id", "tenantId", "trainerId", "name", "modality", "status", "updatedAt")
       SELECT gen_random_uuid(), $1::uuid, $2::uuid, 'Cliente ' || n, 'PRESENCIAL', 'ACTIVE', now()
       FROM generate_series(1, 70000) AS n`,
      [big.tenantId, big.userId],
    );
    const dashboard = await request(app.http)
      .get('/v1/dashboard')
      .set(auth(big.accessToken))
      .expect(200);
    expect(dashboard.body).toMatchObject({
      activeClients: 70000,
      inactiveClients: 0,
      sessionsLast7Days: 0,
      pendingAnamneses: 0,
      clientsWithoutActiveSheet: 70000,
    });
    expect(dashboard.body.clientsInactiveFor14Days).toHaveLength(50);
    expect(dashboard.body.clientsInactiveFor14Days[0].lastSessionAt).toBeNull();
  });

  it('isolation: another tenant gets 404, another trainer of the tenant gets 403, another link gets 404', async () => {
    const clientId = (await insertClient(db, trainer.tenantId, trainer.userId)).id;
    const sheet = await insertSheet(clientId);
    const link = await openLink(clientId);
    const start = startBody(sheet, 0);
    await request(app.http)
      .post('/v1/link/sessions')
      .set(auth(link.session))
      .send(start)
      .expect(201);

    const outsider = await registerTrainer(app.http, 'outsider');
    await request(app.http)
      .get(`/v1/clients/${clientId}/sessions`)
      .set(auth(outsider.accessToken))
      .expect(404);
    await request(app.http)
      .post(`/v1/clients/${clientId}/sessions`)
      .set(auth(outsider.accessToken))
      .send(startBody(sheet, 0))
      .expect(404);
    await request(app.http)
      .get(`/v1/clients/${clientId}/progress?exerciseId=${exerciseA}`)
      .set(auth(outsider.accessToken))
      .expect(404);

    // A second trainer of the same tenant with the TRAINER role only (no `client:read:tenant`).
    const { TokenService } = await import('../../src/auth/token.service.js');
    const tokens = app.app.get(TokenService);
    const role = await db.owner.role.findFirstOrThrow({
      where: { tenantId: null, key: 'TRAINER' },
    });
    const colleague = await db.owner.user.create({
      data: { email: `colleague-${Date.now()}@test.local`, passwordHash: 'x', name: 'Colega' },
    });
    await db.owner.membership.create({
      data: { userId: colleague.id, tenantId: trainer.tenantId, roleId: role.id },
    });
    const signed = await tokens.signAccessToken({
      sub: colleague.id,
      tenantId: trainer.tenantId,
      roleIds: [role.id],
    });
    const forbidden = await request(app.http)
      .get(`/v1/clients/${clientId}/sessions`)
      .set(auth(signed.token))
      .expect(403);
    expect(forbidden.body.code).toBe('FORBIDDEN');
    // The dashboard of a trainer without `client:read:tenant` counts only the own clients.
    const colleagueDashboard = await request(app.http)
      .get('/v1/dashboard')
      .set(auth(signed.token))
      .expect(200);
    expect(colleagueDashboard.body).toMatchObject({
      activeClients: 0,
      sessionsLast7Days: 0,
      clientsInactiveFor14Days: [],
    });
    await request(app.http)
      .post(`/v1/clients/${clientId}/sessions`)
      .set(auth(signed.token))
      .send(startBody(sheet, 0))
      .expect(403);

    // The link of another client of the same tenant cannot touch this session (RN16).
    const otherClient = (await insertClient(db, trainer.tenantId, trainer.userId)).id;
    await insertSheet(otherClient);
    const otherLink = await openLink(otherClient);
    await request(app.http)
      .post(`/v1/link/sessions/${start.id}/sets`)
      .set(auth(otherLink.session))
      .send({ sets: setsOf(sheet.workouts[0]!.exerciseIds, 1) })
      .expect(404);
    await request(app.http)
      .patch(`/v1/link/sessions/${start.id}`)
      .set(auth(otherLink.session))
      .send({ finishedAt: new Date().toISOString() })
      .expect(404);
    const stolenId = await request(app.http)
      .post('/v1/link/sessions')
      .set(auth(otherLink.session))
      .send({ ...start, sheetId: sheet.id })
      .expect(409);
    expect(stolenId.body.code).toBe('CONFLICT');
    const otherSheetUse = await request(app.http)
      .post('/v1/link/sessions')
      .set(auth(otherLink.session))
      .send(startBody(sheet, 0))
      .expect(404);
    expect(otherSheetUse.body.code).toBe('NOT_FOUND');
    const history = await request(app.http)
      .get('/v1/link/history')
      .set(auth(otherLink.session))
      .expect(200);
    expect(history.body.items).toEqual([]);
  });
});
