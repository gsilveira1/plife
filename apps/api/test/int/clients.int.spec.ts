import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { Clock } from '../../src/common/clock';
import { PlatformConfigService } from '../../src/common/platform-config.service';
import { createTestApp, createTestDatabase, registerTrainer } from './harness';
import type { TestApp, TestDatabase, TrainerSession } from './harness';

class FakeClock extends Clock {
  offsetMs = 0;
  override now(): Date {
    return new Date(Date.now() + this.offsetMs);
  }
}

const auth = (token: string) => ({ Authorization: `Bearer ${token}` });

interface ClientBody {
  id: string;
  name: string;
  status: string;
  modality: string;
  trainerId: string;
  hasPin: boolean;
  version: number;
  entitlements: { POSTURE_ASSESSMENT: boolean; SKINFOLD_ASSESSMENT: boolean };
  activeLinkId: string | null;
  activeSheetId: string | null;
  birthDate: string | null;
}

describe('clients module (phase 1)', () => {
  let db: TestDatabase;
  let app: TestApp;
  const platformConfig = () => app.app.get(PlatformConfigService);
  let owner: TrainerSession;
  const clock = new FakeClock();

  async function createClient(
    token: string,
    body: Record<string, unknown>,
    expected = 201,
  ): Promise<ClientBody> {
    const response = await request(app.http)
      .post('/v1/clients')
      .set(auth(token))
      .send({ modality: 'PRESENCIAL', ...body })
      .expect(expected);
    return response.body as ClientBody;
  }

  /** A TRAINER-only colleague in the tenant of `owner` (`:own` scope, section 5.3). */
  async function createColleague(): Promise<{ userId: string; token: string }> {
    const colleague = await db.owner.user.create({
      data: {
        email: `colleague-${Date.now()}-${Math.random()}@test.local`,
        name: 'Colleague',
        passwordHash: 'x',
      },
    });
    const trainerRole = await db.owner.role.findFirstOrThrow({
      where: { tenantId: null, key: 'TRAINER' },
    });
    await db.owner.membership.create({
      data: { userId: colleague.id, tenantId: owner.tenantId, roleId: trainerRole.id },
    });
    const { TokenService } = await import('../../src/auth/token.service.js');
    const tokens = app.app.get(TokenService);
    const signed = await tokens.signAccessToken({
      sub: colleague.id,
      tenantId: owner.tenantId,
      roleIds: [trainerRole.id],
    });
    return { userId: colleague.id, token: signed.token };
  }

  beforeAll(async () => {
    db = await createTestDatabase();
    app = await createTestApp(db, {
      override: (builder) => builder.overrideProvider(Clock).useValue(clock),
      // The LGPD contributors and purgers (A1/S1). The anonymization refuses to run without them.
      modules: async () => [
        (await import('../../src/client-data/client-data.module.js')).ClientDataModule,
      ],
    });
    owner = await registerTrainer(app.http, 'clients-owner');
    // The owner tenant gets a plan without a limit, so the CRUD tests never hit RN36 by accident.
    await db.owner.tenant.update({ where: { id: owner.tenantId }, data: { plan: 'STUDIO' } });
  });

  afterAll(async () => {
    await app.close();
    await db.drop();
  });

  it('creates a client with the modality, the first history row, the PIN, and disabled entitlements', async () => {
    const created = await createClient(owner.accessToken, {
      name: 'Ana Silva',
      phone: '+55 11 99999-0000',
      birthDate: '1990-05-20',
      sex: 'FEMALE',
      goal: 'Hipertrofia',
      modality: 'HIBRIDO',
      pin: '123456',
    });
    expect(created.trainerId).toBe(owner.userId);
    expect(created.status).toBe('ACTIVE');
    expect(created.modality).toBe('HIBRIDO');
    expect(created.hasPin).toBe(true);
    expect(created.birthDate).toBe('1990-05-20');
    expect(created.version).toBe(1);
    expect(created.entitlements).toEqual({ POSTURE_ASSESSMENT: false, SKINFOLD_ASSESSMENT: false });
    expect(created.activeLinkId).toBeNull();
    expect(created.activeSheetId).toBeNull();
    expect(created).not.toHaveProperty('pinHash');

    const history = await request(app.http)
      .get(`/v1/clients/${created.id}/modality-history`)
      .set(auth(owner.accessToken))
      .expect(200);
    expect(history.body).toHaveLength(1);
    expect(history.body[0]).toMatchObject({ from: null, to: 'HIBRIDO', changedBy: owner.userId });
    const rows = await db.owner.clientEntitlement.findMany({ where: { clientId: created.id } });
    expect(rows.map((r) => r.enabled)).toEqual([false, false]);

    // The PIN works on the link right away (RN14).
    const link = await request(app.http)
      .post(`/v1/clients/${created.id}/link`)
      .set(auth(owner.accessToken))
      .expect(201);
    await request(app.http)
      .post('/v1/link/unlock')
      .send({ token: link.body.url.split('/l/')[1], pin: '123456' })
      .expect(200);
    const detail = await request(app.http)
      .get(`/v1/clients/${created.id}`)
      .set(auth(owner.accessToken))
      .expect(200);
    expect(detail.body.activeLinkId).toBe(link.body.link.id);

    const invalid = await request(app.http)
      .post('/v1/clients')
      .set(auth(owner.accessToken))
      .send({ name: 'Sem modalidade' })
      .expect(400);
    expect(invalid.body.code).toBe('VALIDATION_FAILED');
    expect(invalid.body.errors.map((e: { path: string }) => e.path)).toContain('modality');
  });

  it('updates with optimistic concurrency and refuses a stale version', async () => {
    const created = await createClient(owner.accessToken, { name: 'Versionada' });
    const updated = await request(app.http)
      .put(`/v1/clients/${created.id}`)
      .set(auth(owner.accessToken))
      .send({ name: 'Versionada 2', goal: 'Força', birthDate: '2000-01-31', version: 1 })
      .expect(200);
    expect(updated.body.name).toBe('Versionada 2');
    expect(updated.body.goal).toBe('Força');
    expect(updated.body.birthDate).toBe('2000-01-31');
    expect(updated.body.version).toBe(2);
    const stale = await request(app.http)
      .put(`/v1/clients/${created.id}`)
      .set(auth(owner.accessToken))
      .send({ name: 'Perdida', version: 1 })
      .expect(409);
    expect(stale.body.code).toBe('VERSION_CONFLICT');
    const cleared = await request(app.http)
      .put(`/v1/clients/${created.id}`)
      .set(auth(owner.accessToken))
      .send({ goal: null, birthDate: null, version: 2 })
      .expect(200);
    expect(cleared.body.goal).toBeNull();
    expect(cleared.body.birthDate).toBeNull();
  });

  it('lists with filters, search, and cursor pagination ordered by name', async () => {
    const trainer = await registerTrainer(app.http, 'clients-list');
    await db.owner.tenant.update({ where: { id: trainer.tenantId }, data: { plan: 'STUDIO' } });
    const names: [string, string, string][] = [
      ['Carlos', 'CONSULTORIA', 'ACTIVE'],
      ['ana', 'PRESENCIAL', 'ACTIVE'],
      ['Bruno', 'HIBRIDO', 'ACTIVE'],
      ['Beatriz', 'PRESENCIAL', 'ACTIVE'],
      ['Daniel', 'PRESENCIAL', 'ACTIVE'],
    ];
    for (const [name, modality] of names) {
      await createClient(trainer.accessToken, { name, modality });
    }
    const daniel = (
      await request(app.http).get('/v1/clients?q=dan').set(auth(trainer.accessToken)).expect(200)
    ).body.items[0];
    await request(app.http)
      .put(`/v1/clients/${daniel.id}`)
      .set(auth(trainer.accessToken))
      .send({ status: 'INACTIVE', version: 1 })
      .expect(200);

    const seen: string[] = [];
    let cursor: string | null = null;
    let pages = 0;
    do {
      const url: string = `/v1/clients?limit=2${cursor ? `&cursor=${encodeURIComponent(cursor)}` : ''}`;
      const page = await request(app.http).get(url).set(auth(trainer.accessToken)).expect(200);
      expect(page.body.items.length).toBeLessThanOrEqual(2);
      seen.push(...page.body.items.map((i: { name: string }) => i.name));
      cursor = page.body.nextCursor;
      pages += 1;
    } while (cursor);
    expect(pages).toBe(3);
    expect(seen).toHaveLength(5);
    expect(new Set(seen).size).toBe(5);
    // The pages follow the order of the database (`name, id`, with the collation of the database).
    const unpaged = await request(app.http)
      .get('/v1/clients?limit=100')
      .set(auth(trainer.accessToken))
      .expect(200);
    expect(unpaged.body.nextCursor).toBeNull();
    expect(unpaged.body.items.map((i: { name: string }) => i.name)).toEqual(seen);

    const presencial = await request(app.http)
      .get('/v1/clients?modality=PRESENCIAL&status=ACTIVE')
      .set(auth(trainer.accessToken))
      .expect(200);
    expect(presencial.body.items.map((i: { name: string }) => i.name).sort()).toEqual([
      'Beatriz',
      'ana',
    ]);
    const inactive = await request(app.http)
      .get('/v1/clients?status=INACTIVE')
      .set(auth(trainer.accessToken))
      .expect(200);
    expect(inactive.body.items.map((i: { name: string }) => i.name)).toEqual(['Daniel']);
    const search = await request(app.http)
      .get('/v1/clients?q=B')
      .set(auth(trainer.accessToken))
      .expect(200);
    expect(search.body.items.map((i: { name: string }) => i.name).sort()).toEqual([
      'Beatriz',
      'Bruno',
    ]);
    expect(search.body.items[0]).toMatchObject({
      hasPin: false,
      activeSheetId: null,
      medicalClearanceAlert: false,
    });
    const badCursor = await request(app.http)
      .get('/v1/clients?cursor=nope')
      .set(auth(trainer.accessToken))
      .expect(400);
    expect(badCursor.body.code).toBe('VALIDATION_FAILED');
  });

  it(':own against :tenant: a trainer sees only the own clients, the owner sees every client', async () => {
    const colleague = await createColleague();
    const ownersClient = await createClient(owner.accessToken, { name: 'Do Dono' });
    const colleaguesClient = await createClient(colleague.token, { name: 'Do Colega' });
    expect(colleaguesClient.trainerId).toBe(colleague.userId);

    const forbidden = await request(app.http)
      .get(`/v1/clients/${ownersClient.id}`)
      .set(auth(colleague.token))
      .expect(403);
    expect(forbidden.body.code).toBe('FORBIDDEN');
    await request(app.http)
      .put(`/v1/clients/${ownersClient.id}`)
      .set(auth(colleague.token))
      .send({ name: 'Invasão', version: 1 })
      .expect(403);
    await request(app.http)
      .put(`/v1/clients/${ownersClient.id}/modality`)
      .set(auth(colleague.token))
      .send({ modality: 'CONSULTORIA' })
      .expect(403);
    await request(app.http)
      .get(`/v1/clients/${ownersClient.id}/export`)
      .set(auth(colleague.token))
      .expect(403);

    const colleagueList = await request(app.http)
      .get('/v1/clients')
      .set(auth(colleague.token))
      .expect(200);
    expect(colleagueList.body.items.map((i: { id: string }) => i.id)).toEqual([
      colleaguesClient.id,
    ]);
    const askedForOwner = await request(app.http)
      .get(`/v1/clients?trainerId=${owner.userId}`)
      .set(auth(colleague.token))
      .expect(200);
    expect(askedForOwner.body.items).toEqual([]);

    await request(app.http)
      .get(`/v1/clients/${colleaguesClient.id}`)
      .set(auth(owner.accessToken))
      .expect(200);
    const ownerList = await request(app.http)
      .get(`/v1/clients?trainerId=${colleague.userId}`)
      .set(auth(owner.accessToken))
      .expect(200);
    expect(ownerList.body.items.map((i: { id: string }) => i.id)).toEqual([colleaguesClient.id]);

    // Only the owner assigns another trainer, and only a member of the tenant.
    const notOwner = await request(app.http)
      .post('/v1/clients')
      .set(auth(colleague.token))
      .send({ name: 'Para o dono', modality: 'PRESENCIAL', trainerId: owner.userId })
      .expect(403);
    expect(notOwner.body.code).toBe('FORBIDDEN');
    const assigned = await createClient(owner.accessToken, {
      name: 'Para o colega',
      trainerId: colleague.userId,
    });
    expect(assigned.trainerId).toBe(colleague.userId);
    await request(app.http)
      .get(`/v1/clients/${assigned.id}`)
      .set(auth(colleague.token))
      .expect(200);
    const stranger = await registerTrainer(app.http, 'stranger');
    const notMember = await request(app.http)
      .post('/v1/clients')
      .set(auth(owner.accessToken))
      .send({ name: 'Estranho', modality: 'PRESENCIAL', trainerId: stranger.userId })
      .expect(400);
    expect(notMember.body.errors[0].path).toBe('trainerId');
    const reassigned = await request(app.http)
      .put(`/v1/clients/${ownersClient.id}`)
      .set(auth(owner.accessToken))
      .send({ trainerId: colleague.userId, version: 1 })
      .expect(200);
    expect(reassigned.body.trainerId).toBe(colleague.userId);
  });

  it('plan limit (RN36, RN37): FREE allows five active clients; inactivating one frees the slot', async () => {
    const trainer = await registerTrainer(app.http, 'clients-free');
    await db.owner.tenant.update({ where: { id: trainer.tenantId }, data: { plan: 'FREE' } });
    const created: ClientBody[] = [];
    for (let i = 1; i <= 5; i += 1) {
      created.push(await createClient(trainer.accessToken, { name: `Cliente ${i}` }));
    }
    const sixth = await request(app.http)
      .post('/v1/clients')
      .set(auth(trainer.accessToken))
      .send({ name: 'Cliente 6', modality: 'PRESENCIAL' })
      .expect(409);
    expect(sixth.body.code).toBe('PLAN_LIMIT_REACHED');
    expect(sixth.body).toMatchObject({ plan: 'FREE', limit: 5, activeCount: 5 });

    const first = created[0]!;
    await request(app.http)
      .put(`/v1/clients/${first.id}`)
      .set(auth(trainer.accessToken))
      .send({ status: 'INACTIVE', version: first.version })
      .expect(200);
    const sixthAgain = await createClient(trainer.accessToken, { name: 'Cliente 6' });
    expect(sixthAgain.status).toBe('ACTIVE');

    // Reactivation applies the rule too.
    const reactivate = await request(app.http)
      .put(`/v1/clients/${first.id}`)
      .set(auth(trainer.accessToken))
      .send({ status: 'ACTIVE', version: first.version + 1 })
      .expect(409);
    expect(reactivate.body.code).toBe('PLAN_LIMIT_REACHED');
    // A change that does not activate is still allowed at the limit (nothing is blocked for the active clients).
    await request(app.http)
      .put(`/v1/clients/${sixthAgain.id}`)
      .set(auth(trainer.accessToken))
      .send({ name: 'Cliente 6 editado', version: 1 })
      .expect(200);

    // RN37: the admin can change the limit at runtime through the platform configuration.
    const config = await db.owner.platformConfig.findUniqueOrThrow({ where: { key: 'default' } });
    const value = config.value as { planLimits: Record<string, number | null> };
    await db.owner.platformConfig.update({
      where: { key: 'default' },
      data: { value: { ...value, planLimits: { ...value.planLimits, FREE: 6 } } },
    });
    // The test writes the row directly, so it removes the cached value as the admin save does.
    platformConfig().invalidate();
    await request(app.http)
      .put(`/v1/clients/${first.id}`)
      .set(auth(trainer.accessToken))
      .send({ status: 'ACTIVE', version: first.version + 1 })
      .expect(200);
    await db.owner.platformConfig.update({ where: { key: 'default' }, data: { value } });
    platformConfig().invalidate();
    const seventh = await request(app.http)
      .post('/v1/clients')
      .set(auth(trainer.accessToken))
      .send({ name: 'Cliente 7', modality: 'PRESENCIAL' })
      .expect(409);
    expect(seventh.body.limit).toBe(5);

    // Parallel creations with one free slot: the tenant row lock lets exactly one through.
    await request(app.http)
      .put(`/v1/clients/${first.id}`)
      .set(auth(trainer.accessToken))
      .send({ status: 'INACTIVE', version: first.version + 2 })
      .expect(200);
    await request(app.http)
      .put(`/v1/clients/${created[1]!.id}`)
      .set(auth(trainer.accessToken))
      .send({ status: 'INACTIVE', version: 1 })
      .expect(200);
    const race = await Promise.all(
      [1, 2, 3].map((i) =>
        request(app.http)
          .post('/v1/clients')
          .set(auth(trainer.accessToken))
          .send({ name: `Corrida ${i}`, modality: 'PRESENCIAL' }),
      ),
    );
    expect(race.map((r) => r.status).sort()).toEqual([201, 409, 409]);
    const active = await db.owner.client.count({
      where: { tenantId: trainer.tenantId, status: 'ACTIVE', deletedAt: null },
    });
    expect(active).toBe(5);
  });

  it('modality change keeps the history and is a no-op for the same value (RN24)', async () => {
    const created = await createClient(owner.accessToken, {
      name: 'Modal',
      modality: 'PRESENCIAL',
    });
    const same = await request(app.http)
      .put(`/v1/clients/${created.id}/modality`)
      .set(auth(owner.accessToken))
      .send({ modality: 'PRESENCIAL' })
      .expect(200);
    expect(same.body.version).toBe(1);
    clock.offsetMs = 1000;
    const changed = await request(app.http)
      .put(`/v1/clients/${created.id}/modality`)
      .set(auth(owner.accessToken))
      .send({ modality: 'CONSULTORIA' })
      .expect(200);
    clock.offsetMs = 0;
    expect(changed.body.modality).toBe('CONSULTORIA');
    expect(changed.body.version).toBe(2);
    const history = await request(app.http)
      .get(`/v1/clients/${created.id}/modality-history`)
      .set(auth(owner.accessToken))
      .expect(200);
    expect(history.body.map((h: { from: string | null; to: string }) => [h.from, h.to])).toEqual([
      ['PRESENCIAL', 'CONSULTORIA'],
      [null, 'PRESENCIAL'],
    ]);
    const audit = await db.owner.auditLog.findFirst({
      where: { action: 'client.modality.change', targetId: created.id },
    });
    expect(audit?.reason).toBe('PRESENCIAL->CONSULTORIA');
  });

  it('entitlements are upserted with the actor, partially, and audited (RN29, RN30)', async () => {
    const created = await createClient(owner.accessToken, { name: 'Direitos' });
    const on = await request(app.http)
      .put(`/v1/clients/${created.id}/entitlements`)
      .set(auth(owner.accessToken))
      .send({ entitlements: { SKINFOLD_ASSESSMENT: true } })
      .expect(200);
    expect(on.body.entitlements).toEqual({ POSTURE_ASSESSMENT: false, SKINFOLD_ASSESSMENT: true });
    // RN30: an existing assessment stays when the flag goes off.
    const assessment = await db.owner.assessment.create({
      data: {
        tenantId: owner.tenantId,
        clientId: created.id,
        trainerId: owner.userId,
        type: 'SKINFOLD',
        performedAt: new Date(),
      },
    });
    const off = await request(app.http)
      .put(`/v1/clients/${created.id}/entitlements`)
      .set(auth(owner.accessToken))
      .send({ entitlements: { SKINFOLD_ASSESSMENT: false, POSTURE_ASSESSMENT: true } })
      .expect(200);
    expect(off.body.entitlements).toEqual({ POSTURE_ASSESSMENT: true, SKINFOLD_ASSESSMENT: false });
    expect(await db.owner.assessment.findUnique({ where: { id: assessment.id } })).not.toBeNull();
    const rows = await db.owner.clientEntitlement.findMany({ where: { clientId: created.id } });
    expect(rows.every((r) => r.changedBy === owner.userId)).toBe(true);
    const audits = await db.owner.auditLog.findMany({
      where: { action: 'client.entitlements.change', targetId: created.id },
    });
    expect(audits).toHaveLength(2);
    expect(audits[1]?.reason).toBe('POSTURE_ASSESSMENT:true,SKINFOLD_ASSESSMENT:false');
    const noop = await request(app.http)
      .put(`/v1/clients/${created.id}/entitlements`)
      .set(auth(owner.accessToken))
      .send({ entitlements: {} })
      .expect(200);
    expect(noop.body.entitlements).toEqual(off.body.entitlements);
  });

  it('LGPD export: client, modality history, consents, and the sections of registered contributors', async () => {
    const created = await createClient(owner.accessToken, { name: 'Exportada', pin: '123456' });
    await db.owner.consent.create({
      data: {
        tenantId: owner.tenantId,
        clientId: created.id,
        termsVersion: '2026-10',
        healthDataConsent: true,
      },
    });
    const { ClientExportRegistry } = await import('../../src/clients/client-export.js');
    const registry = app.app.get(ClientExportRegistry);
    registry.register({
      section: 'sheets',
      collect: async (context) => [{ clientId: context.clientId, name: 'Ficha A' }],
    });
    registry.register({
      section: 'sessions',
      collect: async () => {
        throw new Error('sessions store is down');
      },
    });
    const exported = await request(app.http)
      .get(`/v1/clients/${created.id}/export`)
      .set(auth(owner.accessToken))
      .expect(200);
    expect(exported.body.client).toMatchObject({ id: created.id, name: 'Exportada', hasPin: true });
    expect(exported.body.modalityHistory).toHaveLength(1);
    expect(exported.body.consents).toHaveLength(1);
    expect(exported.body.consents[0]).toMatchObject({
      termsVersion: '2026-10',
      healthDataConsent: true,
    });
    expect(exported.body.sheets).toEqual([{ clientId: created.id, name: 'Ficha A' }]);
    expect(exported.body.sessions).toEqual([]);
    expect(exported.body.anamneses).toEqual([]);
    expect(exported.body.assessments).toEqual([]);
    const audit = await db.owner.auditLog.findFirst({
      where: { action: 'client.export', targetId: created.id },
    });
    expect(audit?.actorId).toBe(owner.userId);
    expect(audit?.reason).toBe('incomplete:sessions');
  });

  it('soft delete revokes the links, hides the client everywhere, and the retention script anonymizes it', async () => {
    const created = await createClient(owner.accessToken, {
      name: 'Excluída',
      phone: '+55 11 90000-0000',
      birthDate: '1985-03-03',
      pin: '123456',
    });
    const link = await request(app.http)
      .post(`/v1/clients/${created.id}/link`)
      .set(auth(owner.accessToken))
      .expect(201);
    const token = link.body.url.split('/l/')[1];
    const session = (
      await request(app.http).post('/v1/link/unlock').send({ token, pin: '123456' }).expect(200)
    ).body.sessionToken;

    await request(app.http)
      .delete(`/v1/clients/${created.id}`)
      .set(auth(owner.accessToken))
      .expect(204);

    for (const path of [
      `/v1/clients/${created.id}`,
      `/v1/clients/${created.id}/modality-history`,
      `/v1/clients/${created.id}/export`,
    ]) {
      const gone = await request(app.http).get(path).set(auth(owner.accessToken)).expect(404);
      expect(gone.body.code).toBe('NOT_FOUND');
    }
    await request(app.http)
      .put(`/v1/clients/${created.id}`)
      .set(auth(owner.accessToken))
      .send({ name: 'Volta', version: 2 })
      .expect(404);
    await request(app.http)
      .put(`/v1/clients/${created.id}/entitlements`)
      .set(auth(owner.accessToken))
      .send({ entitlements: { POSTURE_ASSESSMENT: true } })
      .expect(404);
    await request(app.http)
      .post(`/v1/clients/${created.id}/link`)
      .set(auth(owner.accessToken))
      .expect(404);
    await request(app.http)
      .delete(`/v1/clients/${created.id}`)
      .set(auth(owner.accessToken))
      .expect(404);
    const list = await request(app.http)
      .get('/v1/clients?q=Exclu')
      .set(auth(owner.accessToken))
      .expect(200);
    expect(list.body.items).toEqual([]);
    const validLinks = await db.owner.magicLink.count({
      where: { clientId: created.id, revokedAt: null },
    });
    expect(validLinks).toBe(0);
    await request(app.http)
      .get('/v1/link/manifest.webmanifest')
      .set(auth(session))
      .set('X-Link-Token', token)
      .expect(410);
    const stored = await db.owner.client.findUniqueOrThrow({ where: { id: created.id } });
    expect(stored.deletedAt).not.toBeNull();
    expect(stored.status).toBe('INACTIVE');
    expect(stored.name).toBe('Excluída');
    const audits = await db.owner.auditLog.findMany({
      where: { targetId: { in: [created.id, link.body.link.id] } },
      select: { action: true },
    });
    expect(audits.map((a) => a.action)).toEqual(
      expect.arrayContaining(['client.delete', 'link.revoke']),
    );

    // Retention: nothing before 30 days, then the data is replaced once.
    const { ClientsService, ANONYMIZED_NAME } =
      await import('../../src/clients/clients.service.js');
    const service = app.app.get(ClientsService);
    await expect(service.anonymizeClient(owner.tenantId, created.id)).resolves.toBe(true);
    const anonymized = await db.owner.client.findUniqueOrThrow({ where: { id: created.id } });
    expect(anonymized).toMatchObject({
      name: ANONYMIZED_NAME,
      phone: null,
      birthDate: null,
      pinHash: null,
    });
    expect(anonymized.anonymizedAt).not.toBeNull();
    await expect(service.anonymizeClient(owner.tenantId, created.id)).resolves.toBe(false);
    const live = await createClient(owner.accessToken, { name: 'Viva' });
    await expect(service.anonymizeClient(owner.tenantId, live.id)).rejects.toThrowError(
      /Only a deleted client/,
    );

    const second = await createClient(owner.accessToken, {
      name: 'Excluída 2',
      phone: '+55 11 91111-1111',
    });
    await request(app.http)
      .delete(`/v1/clients/${second.id}`)
      .set(auth(owner.accessToken))
      .expect(204);
    const early = await service.anonymizeDeletedClients(30);
    expect(early.anonymized).toBe(0);
    clock.offsetMs = 31 * 24 * 3600 * 1000;
    const late = await service.anonymizeDeletedClients(30);
    clock.offsetMs = 0;
    expect(late.anonymized).toBe(1);
    expect(late.failed).toBe(0);
    const secondRow = await db.owner.client.findUniqueOrThrow({ where: { id: second.id } });
    expect(secondRow.name).toBe(ANONYMIZED_NAME);
    expect(secondRow.phone).toBeNull();
    const anonAudit = await db.owner.auditLog.findMany({
      where: { action: 'client.anonymize', targetId: second.id },
    });
    expect(anonAudit).toHaveLength(1);
    expect(anonAudit[0]?.actorType).toBe('SYSTEM');
  });

  it('another tenant gets 404 on every route', async () => {
    const created = await createClient(owner.accessToken, { name: 'Isolada' });
    const other = await registerTrainer(app.http, 'clients-other');
    const checks: [string, string, Record<string, unknown> | undefined][] = [
      ['get', `/v1/clients/${created.id}`, undefined],
      ['put', `/v1/clients/${created.id}`, { name: 'xx', version: 1 }],
      ['put', `/v1/clients/${created.id}/modality`, { modality: 'HIBRIDO' }],
      ['get', `/v1/clients/${created.id}/modality-history`, undefined],
      ['put', `/v1/clients/${created.id}/entitlements`, { entitlements: {} }],
      ['get', `/v1/clients/${created.id}/export`, undefined],
      ['delete', `/v1/clients/${created.id}`, undefined],
    ];
    for (const [method, path, body] of checks) {
      const response = await request(app.http)
        [method as 'get' | 'put' | 'delete'](path)
        .set(auth(other.accessToken))
        .send(body);
      expect(response.status, `${method} ${path}`).toBe(404);
      expect(response.body.code).toBe('NOT_FOUND');
    }
    const list = await request(app.http)
      .get('/v1/clients')
      .set(auth(other.accessToken))
      .expect(200);
    expect(list.body.items).toEqual([]);
    const untouched = await db.owner.client.findUniqueOrThrow({ where: { id: created.id } });
    expect(untouched.deletedAt).toBeNull();
    expect(untouched.name).toBe('Isolada');
  });
});
