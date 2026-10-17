import { randomBytes } from 'node:crypto';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { AnamnesisAnswers } from '@personallife/contracts';
import { Clock } from '../../src/common/clock';
import { createTestApp, createTestDatabase, insertClient, registerTrainer } from './harness';
import type { TestApp, TestDatabase, TrainerSession } from './harness';

class FakeClock extends Clock {
  offsetMs = 0;
  override now(): Date {
    return new Date(Date.now() + this.offsetMs);
  }
}

const DAY_MS = 24 * 3600 * 1000;

/** A complete set of answers for the platform template (section 8.4). */
function answersFor(
  modality: 'PRESENCIAL' | 'CONSULTORIA',
  overrides: Record<string, unknown> = {},
) {
  const parq = [
    'parq.heart',
    'parq.chest_pain',
    'parq.balance',
    'parq.chronic',
    'parq.medication',
    'parq.joint',
    'parq.supervision',
  ];
  const answers: Record<string, unknown> = {};
  for (const id of parq) answers[id] = false;
  Object.assign(answers, {
    'health.pain': false,
    'goals.primary': 'fat_loss',
    'goals.experience': 'beginner',
    'routine.sleep_hours': 7,
    'routine.activity': 'light',
    'routine.days_per_week': 3,
  });
  if (modality === 'CONSULTORIA') answers['remote.place'] = ['home'];
  return { ...answers, ...overrides };
}

describe('anamnesis (RN13, RN16, RN19, RN20, RN38, section 9)', () => {
  let db: TestDatabase;
  let app: TestApp;
  let trainer: TrainerSession;
  let clientId: string;
  const clock = new FakeClock();

  const auth = (token: string) => ({ Authorization: `Bearer ${token}` });
  const tokenOf = (url: string): string => url.split('/l/')[1]!;

  async function requestAnamnesis(targetClientId = clientId, accessToken = trainer.accessToken) {
    const response = await request(app.http)
      .post(`/v1/clients/${targetClientId}/anamneses`)
      .set(auth(accessToken))
      .send({})
      .expect(201);
    return response.body as {
      anamnesis: { id: string; status: string; linkId: string; expiresAt: string };
      link: { id: string; url: string; expiresAt: string };
    };
  }

  /** Unlock with the PIN and accept the consent (RN20). Returns the link session token. */
  async function openLink(url: string): Promise<string> {
    const unlocked = await request(app.http)
      .post('/v1/link/unlock')
      .send({ token: tokenOf(url), pin: '123456' })
      .expect(200);
    const session: string = unlocked.body.sessionToken;
    if (unlocked.body.consentRequired) {
      await request(app.http)
        .post('/v1/link/consent')
        .set(auth(session))
        .send({ accepted: true, termsVersion: '2026-10', healthDataConsent: true })
        .expect(204);
    }
    return session;
  }

  beforeAll(async () => {
    db = await createTestDatabase();
    app = await createTestApp(db, {
      override: (builder) => builder.overrideProvider(Clock).useValue(clock),
    });
    trainer = await registerTrainer(app.http, 'anamnesis');
    clientId = (
      await insertClient(db, trainer.tenantId, trainer.userId, { modality: 'PRESENCIAL' })
    ).id;
    await request(app.http)
      .put(`/v1/clients/${clientId}/pin`)
      .set(auth(trainer.accessToken))
      .send({ pin: '123456' })
      .expect(204);
  });

  afterAll(async () => {
    await app.close();
    await db.drop();
  });

  describe('templates', () => {
    it('lists the platform template, saves tenant versions, and rejects a broken showIf', async () => {
      const list = await request(app.http)
        .get('/v1/anamnesis-templates')
        .set(auth(trainer.accessToken))
        .expect(200);
      expect(list.body.items).toHaveLength(1);
      const platform = list.body.items[0];
      expect(platform.tenantId).toBeNull();
      expect(platform.schema.sections.map((s: { id: string }) => s.id)).toEqual([
        'parq',
        'health',
        'goals',
        'routine',
        'remote',
      ]);
      const remote = platform.schema.sections[4];
      expect(remote.showIf).toEqual({ modality: ['CONSULTORIA', 'HIBRIDO'] });
      const parq = platform.schema.sections[0].questions.filter(
        (q: { medicalFlag: boolean }) => q.medicalFlag,
      );
      expect(parq).toHaveLength(7);

      // Copy of the platform template under a new name: version 1 of the tenant.
      const copy = await request(app.http)
        .post('/v1/anamnesis-templates')
        .set(auth(trainer.accessToken))
        .send({ name: 'Minha anamnese', schema: platform.schema, previousTemplateId: platform.id })
        .expect(201);
      expect(copy.body).toMatchObject({
        tenantId: trainer.tenantId,
        name: 'Minha anamnese',
        version: 1,
      });

      // A new version of the tenant template keeps the name and gets version 2.
      const schema2 = {
        sections: [
          ...platform.schema.sections,
          {
            id: 'extra',
            title: 'Extra',
            questions: [{ id: 'extra.q', label: 'Pergunta extra', type: 'TEXT' }],
          },
        ],
      };
      const v2 = await request(app.http)
        .post('/v1/anamnesis-templates')
        .set(auth(trainer.accessToken))
        .send({ name: 'Nome ignorado', schema: schema2, previousTemplateId: copy.body.id })
        .expect(201);
      expect(v2.body).toMatchObject({ name: 'Minha anamnese', version: 2 });
      expect(v2.body.schema.sections[5].questions[0]).toMatchObject({
        required: false,
        medicalFlag: false,
      });

      const listed = await request(app.http)
        .get('/v1/anamnesis-templates')
        .set(auth(trainer.accessToken))
        .expect(200);
      expect(
        listed.body.items.map((t: { name: string; version: number }) => [t.name, t.version]),
      ).toEqual([
        ['Minha anamnese', 2],
        [platform.name, 1],
      ]);
      await request(app.http)
        .get(`/v1/anamnesis-templates/${v2.body.id}`)
        .set(auth(trainer.accessToken))
        .expect(200);

      const broken = await request(app.http)
        .post('/v1/anamnesis-templates')
        .set(auth(trainer.accessToken))
        .send({
          name: 'Quebrada',
          schema: {
            sections: [
              {
                id: 's',
                title: 'S',
                questions: [
                  {
                    id: 'q',
                    label: 'Q',
                    type: 'BOOLEAN',
                    showIf: { answer: { questionId: 'missing', equals: [true] } },
                  },
                ],
              },
            ],
          },
        })
        .expect(400);
      expect(broken.body.code).toBe('VALIDATION_FAILED');
      expect(broken.body.errors[0].path).toBe('schema.sections.0.questions.0.showIf');

      const shape = await request(app.http)
        .post('/v1/anamnesis-templates')
        .set(auth(trainer.accessToken))
        .send({ name: 'Vazia', schema: { sections: [] } })
        .expect(400);
      expect(shape.body.code).toBe('VALIDATION_FAILED');
    });

    it('a tenant template is invisible to another tenant', async () => {
      const other = await registerTrainer(app.http, 'other-templates');
      const list = await request(app.http)
        .get('/v1/anamnesis-templates')
        .set(auth(other.accessToken))
        .expect(200);
      expect(list.body.items.map((t: { tenantId: string | null }) => t.tenantId)).toEqual([null]);
      const mine = await db.owner.anamnesisTemplate.findFirstOrThrow({
        where: { tenantId: trainer.tenantId },
      });
      await request(app.http)
        .get(`/v1/anamnesis-templates/${mine.id}`)
        .set(auth(other.accessToken))
        .expect(404);
    });
  });

  describe('request and submission flow', () => {
    it('request -> unlock -> consent -> view -> submit -> trainer reads with an audit row', async () => {
      // The tenant templates of the first test exist; the request uses the platform template explicitly.
      const platform = await db.owner.anamnesisTemplate.findFirstOrThrow({
        where: { tenantId: null },
      });
      const created = await request(app.http)
        .post(`/v1/clients/${clientId}/anamneses`)
        .set(auth(trainer.accessToken))
        .send({ templateId: platform.id })
        .expect(201);
      const { anamnesis, link } = created.body;
      expect(anamnesis).toMatchObject({
        clientId,
        templateId: platform.id,
        templateVersion: 1,
        status: 'PENDING',
        modalityAtRequest: 'PRESENCIAL',
        submittedAt: null,
        medicalClearanceAlert: false,
        linkId: link.id,
      });
      expect(Date.parse(anamnesis.expiresAt) - Date.parse(anamnesis.requestedAt)).toBe(7 * DAY_MS);
      expect(link.url).toMatch(/^http:\/\/localhost:4321\/l\/[A-Za-z0-9_-]{43}$/);
      expect(link.expiresAt).toBe(anamnesis.expiresAt);
      const stored = await db.owner.magicLink.findUniqueOrThrow({ where: { id: link.id } });
      expect(stored.type).toBe('ANAMNESIS');
      expect(stored.anamnesisId).toBe(anamnesis.id);
      expect(stored.expiresAt?.toISOString()).toBe(anamnesis.expiresAt);

      const unlocked = await request(app.http)
        .post('/v1/link/unlock')
        .send({ token: tokenOf(link.url), pin: '123456' })
        .expect(200);
      expect(unlocked.body.linkType).toBe('ANAMNESIS');
      const session: string = unlocked.body.sessionToken;
      // RN20: the consent comes before the view.
      const blocked = await request(app.http)
        .get('/v1/link/anamnesis')
        .set(auth(session))
        .expect(403);
      expect(blocked.body.code).toBe('CONSENT_REQUIRED');
      await request(app.http)
        .post('/v1/link/consent')
        .set(auth(session))
        .send({ accepted: true, termsVersion: '2026-10', healthDataConsent: true })
        .expect(204);

      const view = await request(app.http).get('/v1/link/anamnesis').set(auth(session)).expect(200);
      expect(view.body).toMatchObject({
        id: anamnesis.id,
        status: 'PENDING',
        modality: 'PRESENCIAL',
        answers: null,
      });
      // The remote section is hidden for PRESENCIAL.
      expect(view.body.schema.sections.map((s: { id: string }) => s.id)).toEqual([
        'parq',
        'health',
        'goals',
        'routine',
      ]);
      expect(view.headers['cache-control']).toBe('no-store');

      const invalid = await request(app.http)
        .post('/v1/link/anamnesis')
        .set(auth(session))
        .send({
          answers: answersFor('PRESENCIAL', { 'parq.heart': 'sim', 'goals.primary': undefined }),
        })
        .expect(400);
      expect(invalid.body.code).toBe('VALIDATION_FAILED');
      expect(invalid.body.errors.map((e: { path: string }) => e.path).sort()).toEqual([
        'answers.goals.primary',
        'answers.parq.heart',
      ]);

      const answers = answersFor('PRESENCIAL', {
        'health.conditions': 'Nenhuma',
        'remote.place': ['home'], // hidden for PRESENCIAL: pruned, not stored
      });
      const submitted = await request(app.http)
        .post('/v1/link/anamnesis')
        .set(auth(session))
        .send({ answers })
        .expect(200);
      expect(submitted.body.status).toBe('SUBMITTED');
      expect(submitted.body.submittedAt).not.toBeNull();
      expect(submitted.body.answers['health.conditions']).toBe('Nenhuma');
      expect(submitted.body.answers['remote.place']).toBeUndefined();

      // The database holds only ciphertext.
      const row = await db.owner.anamnesis.findUniqueOrThrow({ where: { id: anamnesis.id } });
      expect(row.status).toBe('SUBMITTED');
      expect(row.keyVersion).toBe(1);
      expect(row.answersCiphertext).not.toBeNull();
      expect(Buffer.from(row.answersCiphertext!).toString('utf8')).not.toContain('Nenhuma');
      expect(row.medicalClearanceAlert).toBe(false);

      // The client reads the answers again after the submission (read-only).
      const after = await request(app.http)
        .get('/v1/link/anamnesis')
        .set(auth(session))
        .expect(200);
      expect(after.body.status).toBe('SUBMITTED');
      expect(after.body.answers['goals.primary']).toBe('fat_loss');

      // Single submission (RN19).
      const again = await request(app.http)
        .post('/v1/link/anamnesis')
        .set(auth(session))
        .send({ answers })
        .expect(409);
      expect(again.body.code).toBe('ANAMNESIS_ALREADY_SUBMITTED');

      // The trainer reads the detail: decrypted answers plus the audit row in the same request.
      const detail = await request(app.http)
        .get(`/v1/anamneses/${anamnesis.id}`)
        .set(auth(trainer.accessToken))
        .expect(200);
      expect(detail.body.status).toBe('SUBMITTED');
      expect(detail.body.answers['health.conditions']).toBe('Nenhuma');
      expect(detail.body.schema.sections).toHaveLength(4);
      const audit = await db.owner.auditLog.findMany({
        where: { tenantId: trainer.tenantId, targetId: anamnesis.id },
        select: { action: true, actorType: true, actorId: true },
      });
      expect(audit).toEqual(
        expect.arrayContaining([
          { action: 'anamnesis.request', actorType: 'USER', actorId: trainer.userId },
          { action: 'anamnesis.submit', actorType: 'MAGIC_LINK', actorId: link.id },
          { action: 'anamnesis.read', actorType: 'USER', actorId: trainer.userId },
        ]),
      );

      const list = await request(app.http)
        .get(`/v1/clients/${clientId}/anamneses?status=SUBMITTED`)
        .set(auth(trainer.accessToken))
        .expect(200);
      expect(list.body.items.map((a: { id: string }) => a.id)).toEqual([anamnesis.id]);
      expect(list.body.nextCursor).toBeNull();
    });

    it('a new request expires the previous PENDING one and revokes its link (reabrir, RN19)', async () => {
      const first = await requestAnamnesis();
      const firstSession = await openLink(first.link.url);
      const second = await requestAnamnesis();
      expect(second.anamnesis.id).not.toBe(first.anamnesis.id);

      const oldRow = await db.owner.anamnesis.findUniqueOrThrow({
        where: { id: first.anamnesis.id },
      });
      expect(oldRow.status).toBe('EXPIRED');
      const oldLink = await db.owner.magicLink.findUniqueOrThrow({ where: { id: first.link.id } });
      expect(oldLink.revokedAt).not.toBeNull();
      const gone = await request(app.http)
        .get('/v1/link/anamnesis')
        .set(auth(firstSession))
        .expect(410);
      expect(gone.body.code).toBe('LINK_REVOKED');
      const pending = await db.owner.anamnesis.count({ where: { clientId, status: 'PENDING' } });
      expect(pending).toBe(1);

      const list = await request(app.http)
        .get(`/v1/clients/${clientId}/anamneses?limit=2`)
        .set(auth(trainer.accessToken))
        .expect(200);
      expect(list.body.items.map((a: { status: string }) => a.status)).toEqual([
        'PENDING',
        'EXPIRED',
      ]);
      expect(list.body.nextCursor).not.toBeNull();
      const next = await request(app.http)
        .get(`/v1/clients/${clientId}/anamneses?limit=2&cursor=${list.body.nextCursor}`)
        .set(auth(trainer.accessToken))
        .expect(200);
      expect(next.body.items).toHaveLength(1);
      expect(next.body.items[0].status).toBe('SUBMITTED');
      expect(next.body.nextCursor).toBeNull();
    });

    it('RN38: a "sim" in the PAR-Q+ raises the medical clearance alert on the anamnesis and the client', async () => {
      const consultoria = await insertClient(db, trainer.tenantId, trainer.userId, {
        name: 'Remota',
        modality: 'CONSULTORIA',
      });
      await request(app.http)
        .put(`/v1/clients/${consultoria.id}/pin`)
        .set(auth(trainer.accessToken))
        .send({ pin: '123456' })
        .expect(204);
      const created = await requestAnamnesis(consultoria.id);
      const session = await openLink(created.link.url);
      const view = await request(app.http).get('/v1/link/anamnesis').set(auth(session)).expect(200);
      expect(view.body.modality).toBe('CONSULTORIA');
      expect(view.body.schema.sections.map((s: { id: string }) => s.id)).toContain('remote');

      // The remote section is required for CONSULTORIA.
      const missingRemote = await request(app.http)
        .post('/v1/link/anamnesis')
        .set(auth(session))
        .send({ answers: answersFor('PRESENCIAL') })
        .expect(400);
      expect(missingRemote.body.errors.map((e: { path: string }) => e.path)).toEqual([
        'answers.remote.place',
      ]);

      const submitted = await request(app.http)
        .post('/v1/link/anamnesis')
        .set(auth(session))
        .send({
          answers: answersFor('CONSULTORIA', {
            'parq.heart': true,
            'parq.heart.details': 'Pressão alta controlada',
          }),
        })
        .expect(200);
      expect(submitted.body.status).toBe('SUBMITTED');
      const row = await db.owner.anamnesis.findUniqueOrThrow({
        where: { id: created.anamnesis.id },
      });
      expect(row.medicalClearanceAlert).toBe(true);
      const client = await db.owner.client.findUniqueOrThrow({ where: { id: consultoria.id } });
      expect(client.medicalClearanceAlert).toBe(true);
      const detail = await request(app.http)
        .get(`/v1/anamneses/${created.anamnesis.id}`)
        .set(auth(trainer.accessToken))
        .expect(200);
      expect(detail.body.medicalClearanceAlert).toBe(true);
      expect(detail.body.answers['parq.heart.details']).toBe('Pressão alta controlada');
      // Answers of a PRESENCIAL client never reach the log: proven by the redact list of the logger (RC05).
    });

    it('expires a pending request after 7 days: the list marks it EXPIRED and the link is gone', async () => {
      const fresh = await insertClient(db, trainer.tenantId, trainer.userId, { name: 'Lenta' });
      await request(app.http)
        .put(`/v1/clients/${fresh.id}/pin`)
        .set(auth(trainer.accessToken))
        .send({ pin: '123456' })
        .expect(204);
      const created = await requestAnamnesis(fresh.id);
      const session = await openLink(created.link.url);

      clock.offsetMs = 7 * DAY_MS + 1000;
      try {
        const expiredLink = await request(app.http)
          .get('/v1/link/anamnesis')
          .set(auth(session))
          .expect(410);
        expect(expiredLink.body.code).toBe('LINK_EXPIRED');

        const list = await request(app.http)
          .get(`/v1/clients/${fresh.id}/anamneses`)
          .set(auth(trainer.accessToken))
          .expect(200);
        expect(list.body.items[0]).toMatchObject({ id: created.anamnesis.id, status: 'EXPIRED' });
        const link = await db.owner.magicLink.findUniqueOrThrow({ where: { id: created.link.id } });
        expect(link.revokedAt).not.toBeNull();

        // The service rule behind the guard: a direct submit on an expired request answers ANAMNESIS_EXPIRED.
        const { AnamnesisService } = await import('../../src/anamnesis/anamnesis.service.js');
        const service = app.app.get(AnamnesisService);
        await expect(
          service.submit(
            {
              kind: 'link',
              linkId: created.link.id,
              linkVersion: 1,
              tenantId: trainer.tenantId,
              clientId: fresh.id,
              linkType: 'ANAMNESIS',
              anamnesisId: created.anamnesis.id,
              scopes: ['consent:accept', 'anamnesis:view', 'anamnesis:submit'],
              consentGiven: true,
            },
            { answers: answersFor('PRESENCIAL') as AnamnesisAnswers },
          ),
        ).rejects.toMatchObject({ code: 'ANAMNESIS_EXPIRED', status: 410 });
        // The expiry service is idempotent.
        const { AnamnesisExpiryService } =
          await import('../../src/anamnesis/anamnesis-expiry.service.js');
        const expiry = app.app.get(AnamnesisExpiryService);
        expect(await expiry.expirePending(trainer.tenantId, clock.now())).toBe(0);
      } finally {
        clock.offsetMs = 0;
      }
    });

    it('the dev placeholder data key (keyVersion 0) is replaced by a wrapped key on first use', async () => {
      const dev = await registerTrainer(app.http, 'devkey');
      await db.owner.tenantDataKey.update({
        where: { tenantId: dev.tenantId },
        data: { wrappedKey: new Uint8Array(randomBytes(60)), keyVersion: 0 },
      });
      // The registration cached the real key; a process restart (dev) starts with a cold cache.
      const { TenantKeyService } = await import('../../src/crypto/tenant-key.service.js');
      app.app.get(TenantKeyService).forget(dev.tenantId);
      const client = await insertClient(db, dev.tenantId, dev.userId, { name: 'Dev' });
      await request(app.http)
        .put(`/v1/clients/${client.id}/pin`)
        .set(auth(dev.accessToken))
        .send({ pin: '123456' })
        .expect(204);
      const created = await requestAnamnesis(client.id, dev.accessToken);
      const session = await openLink(created.link.url);
      await request(app.http)
        .post('/v1/link/anamnesis')
        .set(auth(session))
        .send({ answers: answersFor('PRESENCIAL') })
        .expect(200);
      const key = await db.owner.tenantDataKey.findUniqueOrThrow({
        where: { tenantId: dev.tenantId },
      });
      expect(key.keyVersion).toBe(1);
      const detail = await request(app.http)
        .get(`/v1/anamneses/${created.anamnesis.id}`)
        .set(auth(dev.accessToken))
        .expect(200);
      expect(detail.body.answers['goals.primary']).toBe('fat_loss');
    });
  });

  describe('authorization', () => {
    it('another tenant gets 404; a colleague that does not own the client gets 403', async () => {
      const submitted = await db.owner.anamnesis.findFirstOrThrow({
        where: { clientId, status: 'SUBMITTED' },
      });
      const other = await registerTrainer(app.http, 'other-anamnesis');
      await request(app.http)
        .post(`/v1/clients/${clientId}/anamneses`)
        .set(auth(other.accessToken))
        .send({})
        .expect(404);
      await request(app.http)
        .get(`/v1/clients/${clientId}/anamneses`)
        .set(auth(other.accessToken))
        .expect(404);
      await request(app.http)
        .get(`/v1/anamneses/${submitted.id}`)
        .set(auth(other.accessToken))
        .expect(404);

      const colleague = await db.owner.user.create({
        data: {
          email: `colleague-an-${Date.now()}@test.local`,
          name: 'Colleague',
          passwordHash: 'x',
        },
      });
      const trainerRole = await db.owner.role.findFirstOrThrow({
        where: { tenantId: null, key: 'TRAINER' },
      });
      await db.owner.membership.create({
        data: { userId: colleague.id, tenantId: trainer.tenantId, roleId: trainerRole.id },
      });
      const { TokenService } = await import('../../src/auth/token.service.js');
      const tokens = app.app.get(TokenService);
      const colleagueToken = (
        await tokens.signAccessToken({
          sub: colleague.id,
          tenantId: trainer.tenantId,
          roleIds: [trainerRole.id],
        })
      ).token;
      const forbidden = await request(app.http)
        .post(`/v1/clients/${clientId}/anamneses`)
        .set(auth(colleagueToken))
        .send({})
        .expect(403);
      expect(forbidden.body.code).toBe('FORBIDDEN');
      await request(app.http)
        .get(`/v1/clients/${clientId}/anamneses`)
        .set(auth(colleagueToken))
        .expect(403);
      await request(app.http)
        .get(`/v1/anamneses/${submitted.id}`)
        .set(auth(colleagueToken))
        .expect(403);
      // No audit row for the denied read.
      const denied = await db.owner.auditLog.count({
        where: { action: 'anamnesis.read', actorId: colleague.id },
      });
      expect(denied).toBe(0);
    });

    it('a CLIENT link session cannot reach the anamnesis routes (RN16)', async () => {
      const created = await request(app.http)
        .post(`/v1/clients/${clientId}/link`)
        .set(auth(trainer.accessToken))
        .expect(201);
      const session = await openLink(created.body.url);
      const blocked = await request(app.http)
        .get('/v1/link/anamnesis')
        .set(auth(session))
        .expect(403);
      expect(blocked.body.code).toBe('FORBIDDEN');
    });

    it('S2: the detail of an anamnesis of a deleted client is 404 and writes no read audit row', async () => {
      const doomed = await insertClient(db, trainer.tenantId, trainer.userId, { name: 'Excluída' });
      await request(app.http)
        .put(`/v1/clients/${doomed.id}/pin`)
        .set(auth(trainer.accessToken))
        .send({ pin: '123456' })
        .expect(204);
      const created = await requestAnamnesis(doomed.id);
      const session = await openLink(created.link.url);
      await request(app.http)
        .post('/v1/link/anamnesis')
        .set(auth(session))
        .send({ answers: answersFor('PRESENCIAL') })
        .expect(200);
      await request(app.http)
        .get(`/v1/anamneses/${created.anamnesis.id}`)
        .set(auth(trainer.accessToken))
        .expect(200);
      await request(app.http)
        .delete(`/v1/clients/${doomed.id}`)
        .set(auth(trainer.accessToken))
        .expect(204);
      const reads = () =>
        db.owner.auditLog.count({
          where: { action: 'anamnesis.read', targetId: created.anamnesis.id },
        });
      const before = await reads();
      const gone = await request(app.http)
        .get(`/v1/anamneses/${created.anamnesis.id}`)
        .set(auth(trainer.accessToken))
        .expect(404);
      expect(gone.body.answers).toBeUndefined();
      expect(await reads()).toBe(before);
    });
  });
});
