import { randomUUID } from 'node:crypto';
import { access, mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { ClientDataPurger } from '../../src/clients/client-purge';
import { createTestApp, createTestDatabase, insertClient, registerTrainer } from './harness';
import type { TestApp, TestDatabase, TrainerSession } from './harness';

/**
 * LGPD (section 9, findings A1/S1 of the MVP review): the export has a filled section for each module,
 * and the anonymization removes every personal and health field of the client from every table.
 */

const PIN = '123456';
const TERMS = '2026-10';
/**
 * Personal and free-text values of one client. Each test uses its own tag, so the values of one client
 * never match the rows of a different client. After the anonymization, no row of any table may contain one.
 */
function markersFor(tag: string) {
  return {
    name: `Joana Marcadora ${tag}`,
    phone: `+55 51 9${tag}-7777`,
    goal: `MARCA-OBJETIVO-CLIENTE-${tag}`,
    skinfoldNotes: `MARCA-NOTAS-DOBRAS-${tag}`,
    postureNotes: `MARCA-NOTAS-POSTURA-${tag}`,
    findingNote: `MARCA-ACHADO-POSTURA-${tag}`,
    sheetGoal: `MARCA-OBJETIVO-FICHA-${tag}`,
    itemNotes: `MARCA-NOTAS-EXERCICIO-${tag}`,
    answer: `MARCA-RESPOSTA-SAUDE-${tag}`,
  };
}
type Markers = ReturnType<typeof markersFor>;
const FOLDS = {
  chest: 5,
  triceps: 7,
  midaxillary: 3,
  subscapular: 5,
  thigh: 10,
  suprailiac: 3,
  abdominal: 11,
};

function anamnesisAnswers(markers: Markers): Record<string, unknown> {
  const answers: Record<string, unknown> = {};
  for (const id of [
    'parq.heart',
    'parq.chest_pain',
    'parq.balance',
    'parq.chronic',
    'parq.medication',
    'parq.joint',
    'parq.supervision',
  ])
    answers[id] = false;
  return {
    ...answers,
    'parq.heart': true,
    'parq.heart.details': markers.answer,
    'health.pain': false,
    'goals.primary': 'fat_loss',
    'goals.experience': 'beginner',
    'routine.sleep_hours': 7,
    'routine.activity': 'light',
    'routine.days_per_week': 3,
  };
}

describe('client LGPD export and anonymization (A1/S1)', () => {
  let db: TestDatabase;
  let app: TestApp;
  let trainer: TrainerSession;
  let mediaDir: string;

  const auth = (token: string) => ({ Authorization: `Bearer ${token}` });
  const tokenOf = (url: string): string => url.split('/l/')[1]!;

  async function unlock(url: string): Promise<string> {
    const unlocked = await request(app.http)
      .post('/v1/link/unlock')
      .set('x-forwarded-for', '203.0.113.7')
      .send({ token: tokenOf(url), pin: PIN })
      .expect(200);
    const session: string = unlocked.body.sessionToken;
    if (unlocked.body.consentRequired) {
      await request(app.http)
        .post('/v1/link/consent')
        .set(auth(session))
        .send({ accepted: true, termsVersion: TERMS, healthDataConsent: true })
        .expect(204);
    }
    return session;
  }

  /** A client with data in every module: anamnesis, both assessments, an active sheet, and a session. */
  async function clientWithDataEverywhere(markers: Markers): Promise<{
    clientId: string;
    sessionId: string;
    photoKey: string;
  }> {
    const created = await request(app.http)
      .post('/v1/clients')
      .set(auth(trainer.accessToken))
      .send({
        name: markers.name,
        phone: markers.phone,
        birthDate: '1990-03-04',
        sex: 'FEMALE',
        goal: markers.goal,
        modality: 'PRESENCIAL',
        pin: PIN,
      })
      .expect(201);
    const clientId: string = created.body.id;
    await request(app.http)
      .put(`/v1/clients/${clientId}/entitlements`)
      .set(auth(trainer.accessToken))
      .send({ entitlements: { POSTURE_ASSESSMENT: true, SKINFOLD_ASSESSMENT: true } })
      .expect(200);

    // Anamnesis through the link: encrypted answers and a consent row with the IP hash.
    const anamnesis = await request(app.http)
      .post(`/v1/clients/${clientId}/anamneses`)
      .set(auth(trainer.accessToken))
      .send({})
      .expect(201);
    const anamnesisSession = await unlock(anamnesis.body.link.url);
    await request(app.http)
      .post('/v1/link/anamnesis')
      .set(auth(anamnesisSession))
      .send({ answers: anamnesisAnswers(markers) })
      .expect(200);

    // Assessments: skinfold with notes, posture with notes, a finding note, and one stored photo.
    await request(app.http)
      .post(`/v1/clients/${clientId}/assessments/skinfold`)
      .set(auth(trainer.accessToken))
      .send({
        performedAt: '2026-10-17T10:00:00.000Z',
        heightCm: 165,
        weightKg: 60,
        folds: FOLDS,
        girths: { waist: 70 },
        notes: markers.skinfoldNotes,
      })
      .expect(201);
    const target = await request(app.http)
      .post('/v1/media/uploads')
      .set(auth(trainer.accessToken))
      .send({ purpose: 'POSTURE_PHOTO', contentType: 'image/jpeg', sizeBytes: 3 })
      .expect(201);
    const uploadUrl = new URL(target.body.uploadUrl);
    await request(app.http)
      .put(`${uploadUrl.pathname}${uploadUrl.search}`)
      .set('content-type', 'image/jpeg')
      .send(Buffer.from('abc'))
      .expect(200);
    await request(app.http)
      .post(`/v1/clients/${clientId}/assessments/posture`)
      .set(auth(trainer.accessToken))
      .send({
        performedAt: '2026-10-17T11:00:00.000Z',
        notes: markers.postureNotes,
        findings: [
          {
            view: 'ANTERIOR',
            deviation: 'KNEE_VALGUS',
            severity: 'MODERATE',
            note: markers.findingNote,
          },
        ],
        photoKeys: [target.body.key],
      })
      .expect(201);

    // An active sheet with free text, then a session through the CLIENT link with an Idempotency-Key.
    const exercise = await db.owner.exercise.create({
      data: { tenantId: trainer.tenantId, name: 'Supino reto' },
    });
    const sheet = await db.owner.workoutSheet.create({
      data: {
        tenantId: trainer.tenantId,
        clientId,
        trainerId: trainer.userId,
        name: `Ficha da ${markers.name}`,
        goal: markers.sheetGoal,
        status: 'ACTIVE',
        activatedAt: new Date(Date.now() - 3600_000),
        workouts: {
          create: [
            {
              tenantId: trainer.tenantId,
              name: 'Treino A',
              order: 0,
              items: {
                create: [
                  {
                    tenantId: trainer.tenantId,
                    exerciseId: exercise.id,
                    order: 0,
                    sets: 3,
                    reps: '10',
                    notes: markers.itemNotes,
                  },
                ],
              },
            },
          ],
        },
      },
      include: { workouts: true },
    });
    const link = await request(app.http)
      .post(`/v1/clients/${clientId}/link`)
      .set(auth(trainer.accessToken))
      .expect(201);
    const linkSession = await unlock(link.body.url);
    const sessionId = randomUUID();
    await request(app.http)
      .post('/v1/link/sessions')
      .set(auth(linkSession))
      .set('Idempotency-Key', sessionId)
      .send({
        id: sessionId,
        sheetId: sheet.id,
        workoutId: sheet.workouts[0]!.id,
        startedAt: new Date(Date.now() - 1800_000).toISOString(),
      })
      .expect(201);
    await request(app.http)
      .post(`/v1/link/sessions/${sessionId}/sets`)
      .set(auth(linkSession))
      .set('Idempotency-Key', randomUUID())
      .send({
        sets: [
          {
            id: randomUUID(),
            exerciseId: exercise.id,
            setNumber: 1,
            reps: 10,
            loadKg: 20,
            loggedAt: new Date().toISOString(),
          },
        ],
      })
      .expect(200);
    await request(app.http)
      .patch(`/v1/link/sessions/${sessionId}`)
      .set(auth(linkSession))
      .send({ finishedAt: new Date().toISOString(), perceivedEffort: 8 })
      .expect(200);
    return { clientId, sessionId, photoKey: target.body.key as string };
  }

  /** Counts the rows of every public table whose JSON text contains `marker`. */
  async function tablesThatContain(marker: string): Promise<string[]> {
    const tables = await db.ownerPool.query<{ table_name: string }>(
      `SELECT table_name FROM information_schema.tables
        WHERE table_schema = 'public' AND table_type = 'BASE TABLE' AND table_name <> '_prisma_migrations'`,
    );
    const hits: string[] = [];
    for (const { table_name: table } of tables.rows) {
      const result = await db.ownerPool.query<{ n: number }>(
        `SELECT count(*)::int AS n FROM "${table}" t WHERE row_to_json(t)::text LIKE $1`,
        [`%${marker}%`],
      );
      if ((result.rows[0]?.n ?? 0) > 0) hits.push(table);
    }
    return hits;
  }

  /** Inserts one notice of the client for the trainer (the owner connection ignores RLS). */
  async function insertNotice(clientId: string): Promise<string> {
    const row = await db.owner.notice.create({
      data: {
        tenantId: trainer.tenantId,
        userId: trainer.userId,
        type: 'CLIENT_REPLIED',
        subjectKey: `client:${clientId}:${randomUUID()}`,
        clientId,
      },
      select: { id: true },
    });
    return row.id;
  }

  beforeAll(async () => {
    db = await createTestDatabase();
    mediaDir = await mkdtemp(path.join(os.tmpdir(), 'pl-media-lgpd-'));
    app = await createTestApp(db, {
      env: {
        MEDIA_STORAGE: 'local',
        MEDIA_LOCAL_DIR: mediaDir,
        PUBLIC_API_URL: 'http://localhost:3000',
      },
      modules: async () => [
        (await import('../../src/client-data/client-data.module.js')).ClientDataModule,
      ],
    });
    trainer = await registerTrainer(app.http, 'lgpd');
    await db.owner.tenant.update({ where: { id: trainer.tenantId }, data: { plan: 'STUDIO' } });
  });

  afterAll(async () => {
    await app.close();
    await db.drop();
    await rm(mediaDir, { recursive: true, force: true });
  });

  it('the export of a client with data in every module has every section filled', async () => {
    const markers = markersFor('1111');
    const { clientId, sessionId } = await clientWithDataEverywhere(markers);
    const exported = await request(app.http)
      .get(`/v1/clients/${clientId}/export`)
      .set(auth(trainer.accessToken))
      .expect(200);
    const body = exported.body as {
      anamneses: { status: string; answers: Record<string, unknown> | null }[];
      assessments: { type: string; notes: string | null }[];
      sheets: { name: string; goal: string | null }[];
      sessions: { id: string; sets: unknown[] }[];
    };
    expect(body.anamneses).toHaveLength(1);
    expect(body.anamneses[0]).toMatchObject({ status: 'SUBMITTED' });
    expect(body.anamneses[0]?.answers?.['parq.heart.details']).toBe(markers.answer);
    expect(body.assessments.map((a) => a.type).sort()).toEqual(['POSTURE', 'SKINFOLD']);
    expect(body.sheets).toHaveLength(1);
    expect(body.sheets[0]).toMatchObject({ goal: markers.sheetGoal });
    expect(body.sessions).toHaveLength(1);
    expect(body.sessions[0]).toMatchObject({ id: sessionId });
    expect(body.sessions[0]?.sets).toHaveLength(1);
    const audit = await db.owner.auditLog.findFirstOrThrow({
      where: { action: 'client.export', targetId: clientId },
    });
    expect(audit.reason).toBeNull();
  });

  it('after the anonymization, no personal or health field of the client remains in any table', async () => {
    const markers = markersFor('2222');
    const { clientId, sessionId, photoKey } = await clientWithDataEverywhere(markers);
    const photoFile = path.join(mediaDir, ...photoKey.split('/'));
    await expect(access(photoFile)).resolves.toBeUndefined();
    const linkIds = (
      await db.owner.magicLink.findMany({ where: { clientId }, select: { id: true } })
    ).map((link) => link.id);
    const linkScopes = linkIds.map((id) => `link:${id}`);
    expect(await db.owner.idempotencyKey.count({ where: { scope: { in: linkScopes } } })).toBe(2);
    const before = await tablesThatContain(markers.name);
    expect(before).toContain('clients');
    // Notices plan, step 3: the notices of the client go; the notices of a different client stay.
    const otherClient = await insertClient(db, trainer.tenantId, trainer.userId);
    await insertNotice(clientId);
    await insertNotice(clientId);
    const otherNotice = await insertNotice(otherClient.id);

    await request(app.http)
      .delete(`/v1/clients/${clientId}`)
      .set(auth(trainer.accessToken))
      .expect(204);
    const { ClientsService } = await import('../../src/clients/clients.service.js');
    await expect(
      app.app.get(ClientsService).anonymizeClient(trainer.tenantId, clientId),
    ).resolves.toBe(true);

    for (const [field, marker] of Object.entries(markers)) {
      expect({ field, tables: await tablesThatContain(marker) }).toEqual({ field, tables: [] });
    }
    const client = await db.owner.client.findUniqueOrThrow({ where: { id: clientId } });
    expect(client).toMatchObject({
      phone: null,
      birthDate: null,
      sex: null,
      goal: null,
      pinHash: null,
      medicalClearanceAlert: false,
    });
    const anamneses = await db.owner.anamnesis.findMany({ where: { clientId } });
    expect(anamneses.length).toBeGreaterThan(0);
    for (const row of anamneses) {
      expect(row.answersCiphertext).toBeNull();
      expect(row.keyVersion).toBeNull();
      expect(row.medicalClearanceAlert).toBe(false);
    }
    const assessments = await db.owner.assessment.findMany({
      where: { clientId },
      include: { skinfold: true, posture: true },
    });
    expect(assessments).toHaveLength(2);
    for (const row of assessments) {
      expect(row.notes).toBeNull();
      expect(row.skinfold).toBeNull();
      expect(row.posture).toBeNull();
    }
    const consents = await db.owner.consent.findMany({ where: { clientId } });
    expect(consents.length).toBeGreaterThan(0);
    for (const row of consents) {
      expect(row.ipHash).toBeNull();
      expect(row.linkId).toBeNull();
    }
    const session = await db.owner.trainingSession.findUniqueOrThrow({ where: { id: sessionId } });
    expect(session.perceivedEffort).toBeNull();
    expect(await db.owner.idempotencyKey.count({ where: { scope: { in: linkScopes } } })).toBe(0);
    expect(await db.owner.notice.count({ where: { clientId } })).toBe(0);
    const otherNotices = await db.owner.notice.findMany({
      where: { clientId: otherClient.id },
      select: { id: true },
    });
    expect(otherNotices).toEqual([{ id: otherNotice }]);
    await expect(access(photoFile)).rejects.toThrowError();
    const audit = await db.owner.auditLog.findFirstOrThrow({
      where: { action: 'client.anonymize', targetId: clientId },
    });
    expect(audit.actorType).toBe('SYSTEM');
  });

  it('the anonymization refuses to run without the notices purger, and changes nothing', async () => {
    const { ClientsService, ClientPurgeIncompleteError } =
      await import('../../src/clients/clients.service.js');
    const { ClientPurgeRegistry } = await import('../../src/clients/client-purge.js');
    const registry = app.app.get(ClientPurgeRegistry);
    expect(registry.missingSections()).toEqual([]);
    const client = await insertClient(db, trainer.tenantId, trainer.userId);
    await db.owner.client.update({ where: { id: client.id }, data: { deletedAt: new Date() } });
    const notice = await insertNotice(client.id);

    // The registry keeps its purgers in this array: take the notices purger out for this test only.
    const purgers = registry.all() as ClientDataPurger[];
    const index = purgers.findIndex((purger) => purger.section === 'notices');
    expect(index).toBeGreaterThanOrEqual(0);
    const [noticesPurger] = purgers.splice(index, 1);
    try {
      const error = await app.app
        .get(ClientsService)
        .anonymizeClient(trainer.tenantId, client.id)
        .catch((caught: unknown) => caught);
      expect(error).toBeInstanceOf(ClientPurgeIncompleteError);
      expect((error as InstanceType<typeof ClientPurgeIncompleteError>).missingSections).toEqual([
        'notices',
      ]);
    } finally {
      purgers.splice(index, 0, noticesPurger!);
    }
    const row = await db.owner.client.findUniqueOrThrow({ where: { id: client.id } });
    expect(row.anonymizedAt).toBeNull();
    expect(
      await db.owner.notice.findMany({ where: { clientId: client.id }, select: { id: true } }),
    ).toEqual([{ id: notice }]);
  });
});
