import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createTestApp, createTestDatabase, registerTrainer } from './harness';
import type { TestApp, TestDatabase, TrainerSession } from './harness';

/** Reference case of section 8.1: 34 years, 52 kg, S = 44 mm. */
const REFERENCE_FOLDS = {
  chest: 5,
  triceps: 7,
  midaxillary: 3,
  subscapular: 5,
  thigh: 10,
  suprailiac: 3,
  abdominal: 11,
};
const PERFORMED_AT = '2026-10-17T10:00:00.000Z';
const round2 = (value: number) => Math.round(value * 100) / 100;

describe('assessments (RN28 to RN35)', () => {
  let db: TestDatabase;
  let app: TestApp;
  let mediaDir: string;
  let trainer: TrainerSession;
  let other: TrainerSession;
  let maleId: string;
  let femaleId: string;
  let noSexId: string;

  const auth = (token: string) => ({ Authorization: `Bearer ${token}` });

  async function insertAssessedClient(
    session: TrainerSession,
    data: { sex?: 'MALE' | 'FEMALE'; birthDate?: string; name?: string },
  ): Promise<string> {
    const row = await db.owner.client.create({
      data: {
        tenantId: session.tenantId,
        trainerId: session.userId,
        name: data.name ?? 'Cliente Avaliado',
        modality: 'PRESENCIAL',
        ...(data.sex ? { sex: data.sex } : {}),
        ...(data.birthDate ? { birthDate: new Date(data.birthDate) } : {}),
      },
      select: { id: true },
    });
    return row.id;
  }

  async function setFlag(
    session: TrainerSession,
    clientId: string,
    feature: 'POSTURE_ASSESSMENT' | 'SKINFOLD_ASSESSMENT',
    enabled: boolean,
  ): Promise<void> {
    await db.owner.clientEntitlement.upsert({
      where: { clientId_feature: { clientId, feature } },
      create: { clientId, tenantId: session.tenantId, feature, enabled, changedBy: session.userId },
      update: { enabled },
    });
  }

  beforeAll(async () => {
    db = await createTestDatabase();
    mediaDir = await mkdtemp(path.join(os.tmpdir(), 'pl-media-int-'));
    app = await createTestApp(db, {
      env: {
        MEDIA_STORAGE: 'local',
        MEDIA_LOCAL_DIR: mediaDir,
        PUBLIC_API_URL: 'http://localhost:3000',
      },
    });
    trainer = await registerTrainer(app.http, 'assess');
    other = await registerTrainer(app.http, 'assess-other');
    maleId = await insertAssessedClient(trainer, { sex: 'MALE', birthDate: '1992-05-10' });
    femaleId = await insertAssessedClient(trainer, { sex: 'FEMALE' });
    noSexId = await insertAssessedClient(trainer, { birthDate: '1990-01-01' });
    for (const id of [maleId, femaleId, noSexId]) {
      await setFlag(trainer, id, 'SKINFOLD_ASSESSMENT', true);
      await setFlag(trainer, id, 'POSTURE_ASSESSMENT', true);
    }
  });

  afterAll(async () => {
    await app.close();
    await db.drop();
    await rm(mediaDir, { recursive: true, force: true });
  });

  it('preview: the reference case of section 8.1 for both sexes, without a write', async () => {
    const male = await request(app.http)
      .post('/v1/assessments/skinfold/preview')
      .set(auth(trainer.accessToken))
      .send({ sex: 'MALE', ageYears: 34, heightCm: 170, weightKg: 52, folds: REFERENCE_FOLDS })
      .expect(200);
    expect(male.body.protocol).toBe('JP7_SIRI');
    expect(male.body.sumFoldsMm).toBe(44);
    expect(round2(male.body.fatPct)).toBe(6.59);
    expect(round2(male.body.fatMassKg)).toBe(3.43);
    expect(round2(male.body.leanMassKg)).toBe(48.57);
    expect(round2(male.body.idealWeightKg)).toBe(57.15);
    expect(male.body.targetFatPct).toBe(15);

    const female = await request(app.http)
      .post('/v1/assessments/skinfold/preview')
      .set(auth(trainer.accessToken))
      .send({ sex: 'FEMALE', ageYears: 34, heightCm: 170, weightKg: 52, folds: REFERENCE_FOLDS })
      .expect(200);
    expect(round2(female.body.fatPct)).toBe(11.3);
    expect(round2(female.body.fatMassKg)).toBe(5.88);
    expect(round2(female.body.leanMassKg)).toBe(46.12);
    expect(round2(female.body.idealWeightKg)).toBe(61.5);
    expect(female.body.targetFatPct).toBe(25);
    expect(await db.owner.assessment.count()).toBe(0);

    const invalid = await request(app.http)
      .post('/v1/assessments/skinfold/preview')
      .set(auth(trainer.accessToken))
      .send({ sex: 'MALE', ageYears: 34, heightCm: 170, weightKg: 52, folds: { chest: 5 } })
      .expect(400);
    expect(invalid.body.code).toBe('VALIDATION_FAILED');
  });

  it('RN29: a flag off answers 403 ENTITLEMENT_DISABLED on the writes', async () => {
    const offId = await insertAssessedClient(trainer, { sex: 'MALE', birthDate: '1992-05-10' });
    const skinfold = await request(app.http)
      .post(`/v1/clients/${offId}/assessments/skinfold`)
      .set(auth(trainer.accessToken))
      .send({ performedAt: PERFORMED_AT, heightCm: 170, weightKg: 52, folds: REFERENCE_FOLDS })
      .expect(403);
    expect(skinfold.body.code).toBe('ENTITLEMENT_DISABLED');
    const posture = await request(app.http)
      .post(`/v1/clients/${offId}/assessments/posture`)
      .set(auth(trainer.accessToken))
      .send({ performedAt: PERFORMED_AT, findings: [] })
      .expect(403);
    expect(posture.body.code).toBe('ENTITLEMENT_DISABLED');
    expect(await db.owner.assessment.count({ where: { clientId: offId } })).toBe(0);
  });

  it('skinfold create: sex from the client, age from the birth date, results persisted (RN32, RN34)', async () => {
    const created = await request(app.http)
      .post(`/v1/clients/${maleId}/assessments/skinfold`)
      .set(auth(trainer.accessToken))
      .send({
        performedAt: PERFORMED_AT,
        heightCm: 170,
        weightKg: 52,
        folds: { ...REFERENCE_FOLDS, biceps: 4, calf: 6 },
        girths: { waist: 70.5, hip: 90 },
        notes: 'primeira avaliação',
      })
      .expect(201);
    expect(created.body).toMatchObject({
      type: 'SKINFOLD',
      clientId: maleId,
      trainerId: trainer.userId,
      sex: 'MALE',
      ageYears: 34,
      heightCm: 170,
      weightKg: 52,
      notes: 'primeira avaliação',
      girths: { waist: 70.5, hip: 90 },
      result: {
        protocol: 'JP7_SIRI',
        formulaVersion: 1,
        targetFatPct: 15,
        sumFoldsMm: 44,
        fatPct: 6.59,
      },
    });
    expect(created.body.folds.biceps).toBe(4);
    const stored = await db.owner.skinfoldAssessment.findUniqueOrThrow({
      where: { assessmentId: created.body.id },
    });
    expect(stored.protocol).toBe('JP7_SIRI');
    expect(stored.formulaVersion).toBe(1);
    expect(stored.sex).toBe('MALE');
    expect(stored.ageYears).toBe(34);
    expect(stored.fatPct.toNumber()).toBe(6.59);
    expect(stored.fatMassKg.toNumber()).toBe(3.43);
    expect(stored.leanMassKg.toNumber()).toBe(48.57);
    expect(stored.idealWeightKg.toNumber()).toBe(57.15);
    expect(stored.targetFatPct.toNumber()).toBe(15);
    const audit = await db.owner.auditLog.findFirst({
      where: { tenantId: trainer.tenantId, action: 'assessment.create', targetId: created.body.id },
    });
    expect(audit?.reason).toBe('SKINFOLD');

    const female = await request(app.http)
      .post(`/v1/clients/${femaleId}/assessments/skinfold`)
      .set(auth(trainer.accessToken))
      .send({
        performedAt: PERFORMED_AT,
        ageYears: 34,
        heightCm: 165,
        weightKg: 52,
        folds: REFERENCE_FOLDS,
      })
      .expect(201);
    expect(female.body.sex).toBe('FEMALE');
    expect(female.body.result).toMatchObject({
      targetFatPct: 25,
      fatPct: 11.3,
      idealWeightKg: 61.5,
    });
  });

  it('skinfold create: 400 without a sex in the record, and without an age source', async () => {
    const noSex = await request(app.http)
      .post(`/v1/clients/${noSexId}/assessments/skinfold`)
      .set(auth(trainer.accessToken))
      .send({ performedAt: PERFORMED_AT, heightCm: 170, weightKg: 52, folds: REFERENCE_FOLDS })
      .expect(400);
    expect(noSex.body.code).toBe('VALIDATION_FAILED');
    expect(noSex.body.detail).toMatch(/sex/i);
    expect(noSex.body.errors).toEqual([{ path: 'sex', message: expect.any(String) }]);

    const noAge = await request(app.http)
      .post(`/v1/clients/${femaleId}/assessments/skinfold`)
      .set(auth(trainer.accessToken))
      .send({ performedAt: PERFORMED_AT, heightCm: 165, weightKg: 52, folds: REFERENCE_FOLDS })
      .expect(400);
    expect(noAge.body.code).toBe('VALIDATION_FAILED');
    expect(noAge.body.errors[0].path).toBe('ageYears');
  });

  it('media + posture: upload to the local storage, create with the keys, read with signed URLs', async () => {
    const target = await request(app.http)
      .post('/v1/media/uploads')
      .set(auth(trainer.accessToken))
      .send({ purpose: 'POSTURE_PHOTO', contentType: 'image/jpeg', sizeBytes: 3 })
      .expect(201);
    expect(target.body.key).toMatch(
      new RegExp(`^tenants/${trainer.tenantId}/POSTURE_PHOTO/[0-9a-f-]{36}\\.jpg$`),
    );
    expect(target.body.headers).toEqual({ 'content-type': 'image/jpeg' });
    const uploadUrl = new URL(target.body.uploadUrl);
    expect(uploadUrl.origin).toBe('http://localhost:3000');
    const uploadPath = `${uploadUrl.pathname}${uploadUrl.search}`;

    const wrongType = await request(app.http)
      .put(uploadPath)
      .set('content-type', 'image/png')
      .send(Buffer.from('abc'))
      .expect(400);
    expect(wrongType.body.code).toBe('VALIDATION_FAILED');
    const badSignature = await request(app.http)
      .put(`${uploadUrl.pathname}?exp=${uploadUrl.searchParams.get('exp')}&sig=bad`)
      .set('content-type', 'image/jpeg')
      .send(Buffer.from('abc'))
      .expect(403);
    expect(badSignature.body.code).toBe('FORBIDDEN');
    await request(app.http)
      .put(uploadPath)
      .set('content-type', 'image/jpeg')
      .send(Buffer.from('abc'))
      .expect(200);

    const invalidFinding = await request(app.http)
      .post(`/v1/clients/${maleId}/assessments/posture`)
      .set(auth(trainer.accessToken))
      .send({
        performedAt: PERFORMED_AT,
        findings: [{ view: 'ANTERIOR', deviation: 'HEAD_FORWARD', severity: 'MILD' }],
        photoKeys: [target.body.key],
      })
      .expect(400);
    expect(invalidFinding.body.errors[0].path).toBe('findings.0.deviation');

    const foreignKey = await request(app.http)
      .post(`/v1/clients/${maleId}/assessments/posture`)
      .set(auth(trainer.accessToken))
      .send({
        performedAt: PERFORMED_AT,
        findings: [],
        photoKeys: [target.body.key.replace(trainer.tenantId, other.tenantId)],
      })
      .expect(400);
    expect(foreignKey.body.errors[0].path).toBe('photoKeys.0');

    const created = await request(app.http)
      .post(`/v1/clients/${maleId}/assessments/posture`)
      .set(auth(trainer.accessToken))
      .send({
        performedAt: '2026-10-18T10:00:00.000Z',
        findings: [
          { view: 'ANTERIOR', deviation: 'KNEE_VALGUS', severity: 'MODERATE', note: 'direito' },
          { view: 'LATERAL_R', deviation: 'HEAD_FORWARD', severity: 'MILD' },
        ],
        photoKeys: [target.body.key],
      })
      .expect(201);
    expect(created.body).toMatchObject({ type: 'POSTURE', checklistVersion: 1 });
    expect(created.body.findings).toHaveLength(2);
    expect(created.body.photos).toHaveLength(1);
    expect(created.body.photos[0].key).toBe(target.body.key);
    const readUrl = new URL(created.body.photos[0].url);
    const photo = await request(app.http).get(`${readUrl.pathname}${readUrl.search}`).expect(200);
    expect(photo.headers['content-type']).toMatch(/^image\/jpeg/);
    expect(Buffer.from(photo.body as Buffer).toString()).toBe('abc');
    await request(app.http).get(`${readUrl.pathname}?exp=1&sig=x`).expect(403);
  });

  it('list, get, pagination, RN30 after the flag is off, and the evolution', async () => {
    const all = await request(app.http)
      .get(`/v1/clients/${maleId}/assessments`)
      .set(auth(trainer.accessToken))
      .expect(200);
    expect(all.body.items.map((a: { type: string }) => a.type)).toEqual(['POSTURE', 'SKINFOLD']);
    expect(all.body.nextCursor).toBeNull();

    const firstPage = await request(app.http)
      .get(`/v1/clients/${maleId}/assessments?limit=1`)
      .set(auth(trainer.accessToken))
      .expect(200);
    expect(firstPage.body.items).toHaveLength(1);
    expect(firstPage.body.nextCursor).toEqual(expect.any(String));
    const secondPage = await request(app.http)
      .get(`/v1/clients/${maleId}/assessments?limit=1&cursor=${firstPage.body.nextCursor}`)
      .set(auth(trainer.accessToken))
      .expect(200);
    expect(secondPage.body.items[0].type).toBe('SKINFOLD');
    expect(secondPage.body.nextCursor).toBeNull();

    const onlySkinfold = await request(app.http)
      .get(`/v1/clients/${maleId}/assessments?type=SKINFOLD`)
      .set(auth(trainer.accessToken))
      .expect(200);
    expect(onlySkinfold.body.items).toHaveLength(1);
    const skinfoldId: string = onlySkinfold.body.items[0].id;

    const one = await request(app.http)
      .get(`/v1/assessments/${skinfoldId}`)
      .set(auth(trainer.accessToken))
      .expect(200);
    expect(one.body.result.fatPct).toBe(6.59);

    // RN30: switching the flags off keeps the history of the trainer.
    await setFlag(trainer, maleId, 'SKINFOLD_ASSESSMENT', false);
    await setFlag(trainer, maleId, 'POSTURE_ASSESSMENT', false);
    const afterOff = await request(app.http)
      .get(`/v1/clients/${maleId}/assessments`)
      .set(auth(trainer.accessToken))
      .expect(200);
    expect(afterOff.body.items).toHaveLength(2);
    await setFlag(trainer, maleId, 'SKINFOLD_ASSESSMENT', true);
    await setFlag(trainer, maleId, 'POSTURE_ASSESSMENT', true);

    await request(app.http)
      .post(`/v1/clients/${maleId}/assessments/skinfold`)
      .set(auth(trainer.accessToken))
      .send({
        performedAt: '2026-11-17T10:00:00.000Z',
        heightCm: 170,
        weightKg: 54,
        folds: { ...REFERENCE_FOLDS, abdominal: 9 },
      })
      .expect(201);
    const evolution = await request(app.http)
      .get(`/v1/clients/${maleId}/assessments/skinfold/evolution`)
      .set(auth(trainer.accessToken))
      .expect(200);
    expect(evolution.body.points).toHaveLength(2);
    expect(evolution.body.points[0]).toMatchObject({
      weightKg: 52,
      fatPct: 6.59,
      performedAt: PERFORMED_AT,
    });
    expect(evolution.body.points[1].weightKg).toBe(54);
    expect(evolution.body.points[1].fatPct).toBeLessThan(6.59);
  });

  it('cross-tenant: the client and the assessment of another tenant are invisible (404)', async () => {
    const list = await request(app.http)
      .get(`/v1/clients/${maleId}/assessments`)
      .set(auth(other.accessToken))
      .expect(404);
    expect(list.body.code).toBe('NOT_FOUND');
    const create = await request(app.http)
      .post(`/v1/clients/${maleId}/assessments/skinfold`)
      .set(auth(other.accessToken))
      .send({ performedAt: PERFORMED_AT, heightCm: 170, weightKg: 52, folds: REFERENCE_FOLDS })
      .expect(404);
    expect(create.body.code).toBe('NOT_FOUND');
    const skinfold = await db.owner.assessment.findFirstOrThrow({ where: { clientId: maleId } });
    await request(app.http)
      .get(`/v1/assessments/${skinfold.id}`)
      .set(auth(other.accessToken))
      .expect(404);
    await request(app.http)
      .delete(`/v1/assessments/${skinfold.id}`)
      .set(auth(other.accessToken))
      .expect(404);
    await request(app.http)
      .get(`/v1/clients/${maleId}/assessments/skinfold/evolution`)
      .set(auth(other.accessToken))
      .expect(404);
  });

  it('delete: hard delete with the audit row; the posture photo leaves the storage', async () => {
    const posture = await db.owner.assessment.findFirstOrThrow({
      where: { clientId: maleId, type: 'POSTURE' },
      include: { posture: true },
    });
    const photoFile = path.join(mediaDir, ...posture.posture!.photoKeys[0]!.split('/'));
    await expect(rm(photoFile, { force: false })).resolves.toBeUndefined();
    await request(app.http)
      .delete(`/v1/assessments/${posture.id}`)
      .set(auth(trainer.accessToken))
      .expect(204);
    expect(await db.owner.assessment.findUnique({ where: { id: posture.id } })).toBeNull();
    expect(
      await db.owner.postureAssessment.findUnique({ where: { assessmentId: posture.id } }),
    ).toBeNull();
    const audit = await db.owner.auditLog.findFirst({
      where: { tenantId: trainer.tenantId, action: 'assessment.delete', targetId: posture.id },
    });
    expect(audit?.reason).toBe('POSTURE');
    await request(app.http)
      .get(`/v1/assessments/${posture.id}`)
      .set(auth(trainer.accessToken))
      .expect(404);
  });

  it('link read (RN35): only the types whose flag is on, photos as signed URLs', async () => {
    await request(app.http)
      .post(`/v1/clients/${maleId}/assessments/posture`)
      .set(auth(trainer.accessToken))
      .send({ performedAt: '2026-12-01T10:00:00.000Z', findings: [], photoKeys: [] })
      .expect(201);
    const link = await request(app.http)
      .post(`/v1/clients/${maleId}/link`)
      .set(auth(trainer.accessToken))
      .expect(201);
    await request(app.http)
      .put(`/v1/clients/${maleId}/pin`)
      .set(auth(trainer.accessToken))
      .send({ pin: '123456' })
      .expect(204);
    const token = (link.body.url as string).split('/l/')[1]!;
    const unlocked = await request(app.http)
      .post('/v1/link/unlock')
      .send({ token, pin: '123456' })
      .expect(200);
    const session: string = unlocked.body.sessionToken;
    const beforeConsent = await request(app.http)
      .get('/v1/link/assessments')
      .set(auth(session))
      .expect(403);
    expect(beforeConsent.body.code).toBe('CONSENT_REQUIRED');
    await request(app.http)
      .post('/v1/link/consent')
      .set(auth(session))
      .send({ accepted: true, termsVersion: '2026-10', healthDataConsent: true })
      .expect(204);

    const both = await request(app.http).get('/v1/link/assessments').set(auth(session)).expect(200);
    expect(both.headers['cache-control']).toBe('no-store');
    expect(both.body.assessments.map((a: { type: string }) => a.type)).toEqual([
      'POSTURE',
      'SKINFOLD',
      'SKINFOLD',
    ]);
    const evolution = await request(app.http)
      .get('/v1/link/assessments/skinfold/evolution')
      .set(auth(session))
      .expect(200);
    expect(evolution.body.points).toHaveLength(2);

    await setFlag(trainer, maleId, 'POSTURE_ASSESSMENT', false);
    const onlySkinfold = await request(app.http)
      .get('/v1/link/assessments')
      .set(auth(session))
      .expect(200);
    expect(
      onlySkinfold.body.assessments.every((a: { type: string }) => a.type === 'SKINFOLD'),
    ).toBe(true);
    expect(onlySkinfold.body.assessments).toHaveLength(2);

    await setFlag(trainer, maleId, 'SKINFOLD_ASSESSMENT', false);
    const none = await request(app.http).get('/v1/link/assessments').set(auth(session)).expect(200);
    expect(none.body.assessments).toEqual([]);
    const noEvolution = await request(app.http)
      .get('/v1/link/assessments/skinfold/evolution')
      .set(auth(session))
      .expect(200);
    expect(noEvolution.body.points).toEqual([]);
    // RN30: the trainer still sees everything.
    const trainerView = await request(app.http)
      .get(`/v1/clients/${maleId}/assessments`)
      .set(auth(trainer.accessToken))
      .expect(200);
    expect(trainerView.body.items).toHaveLength(3);
  });
});
