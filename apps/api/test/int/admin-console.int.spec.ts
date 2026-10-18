import { randomUUID } from 'node:crypto';
import path from 'node:path';
import { RequestMethod } from '@nestjs/common';
import { METHOD_METADATA, PATH_METADATA } from '@nestjs/common/constants';
import { MetadataScanner, ModulesContainer } from '@nestjs/core';
import { DEFAULT_PLAN_PRICES } from '@personallife/contracts';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, inject, it, vi } from 'vitest';
import { Clock } from '../../src/common/clock';
import {
  OffsetClock,
  createTestApp,
  createTestDatabase,
  insertClient,
  registerTrainer,
} from './harness';
import type { TestApp, TestDatabase } from './harness';

const SAMPLE_EXERCISES = path.resolve(
  __dirname,
  '..',
  '..',
  '..',
  '..',
  'prisma',
  'seeds',
  'exercises.sample.json',
);

type Method = 'get' | 'post' | 'put' | 'delete' | 'patch';

interface AdminRoute {
  method: Method;
  path: string;
}

/** Every route of the admin controllers, through the Nest explorer metadata. */
function adminRoutes(app: TestApp['app']): AdminRoute[] {
  const scanner = new MetadataScanner();
  const routes: AdminRoute[] = [];
  for (const module of app.get(ModulesContainer).values()) {
    for (const wrapper of module.controllers.values()) {
      const { instance, metatype } = wrapper;
      if (!instance || !metatype) continue;
      const prefix = String(Reflect.getMetadata(PATH_METADATA, metatype) ?? '');
      if (!prefix.startsWith('v1/admin')) continue;
      const prototype = Object.getPrototypeOf(instance) as object;
      for (const name of scanner.getAllMethodNames(prototype)) {
        const handler = (prototype as Record<string, object>)[name]!;
        const method = Reflect.getMetadata(METHOD_METADATA, handler) as RequestMethod | undefined;
        if (method === undefined) continue;
        const sub = String(Reflect.getMetadata(PATH_METADATA, handler) ?? '');
        const full = `/${[prefix, sub].filter((p) => p && p !== '/').join('/')}`.replace(
          /\/+/g,
          '/',
        );
        routes.push({ method: RequestMethod[method]!.toLowerCase() as Method, path: full });
      }
    }
  }
  return routes;
}

interface PlatformSession {
  accessToken: string;
  userId: string;
  secret: string;
}

/** Logs a platform user in. The first login runs the MFA setup (403 MFA_REQUIRED), the next ones verify the code. */
/** The API refuses a second use of one TOTP step (review S4). The second login moves to the next step. */
const clock = new OffsetClock();

async function loginPlatform(
  http: TestApp['http'],
  email: string,
  password: string,
  secret?: string,
): Promise<PlatformSession> {
  const login = await request(http).post('/v1/auth/login').send({ email, password });
  if (login.status === 403) {
    expect(login.body.code).toBe('MFA_REQUIRED');
    const setup = await request(http)
      .post('/v1/auth/mfa/setup')
      .set('Authorization', `Bearer ${login.body.mfaToken}`)
      .expect(200);
    const enabled = await request(http)
      .post('/v1/auth/mfa/enable')
      .set('Authorization', `Bearer ${login.body.mfaToken}`)
      .send({ code: await clock.totp(setup.body.secret) })
      .expect(200);
    return {
      accessToken: enabled.body.accessToken,
      userId: enabled.body.user.id,
      secret: setup.body.secret,
    };
  }
  expect(login.status).toBe(200);
  expect(login.body.mfaRequired).toBe(true);
  if (!secret) throw new Error('secret is required for a second login');
  clock.nextTotpStep();
  const verified = await request(http)
    .post('/v1/auth/mfa/verify')
    .send({ mfaToken: login.body.mfaToken, code: await clock.totp(secret) })
    .expect(200);
  return { accessToken: verified.body.accessToken, userId: verified.body.user.id, secret };
}

describe('admin console (section 7.4, RN05, RN37)', () => {
  let db: TestDatabase;
  let app: TestApp;
  let admin: PlatformSession;
  let trainerToken: string;
  let trainerUserId: string;
  let tenantId: string;

  beforeAll(async () => {
    db = await createTestDatabase();
    app = await createTestApp(db, {
      env: { SEED_EXERCISES_FILE: SAMPLE_EXERCISES },
      override: (builder) => builder.overrideProvider(Clock).useValue(clock),
    });
    const ctx = inject('pgTest');
    admin = await loginPlatform(app.http, ctx.adminEmail, ctx.adminPassword);
    const trainer = await registerTrainer(app.http, 'admin-console');
    trainerToken = trainer.accessToken;
    trainerUserId = trainer.userId;
    tenantId = trainer.tenantId;
  });

  afterAll(async () => {
    await app.close();
    await db.drop();
  });

  const asAdmin = (token = admin.accessToken) => ({ Authorization: `Bearer ${token}` });

  it('denies every admin route to a TRAINER token and to an anonymous caller', async () => {
    const routes = adminRoutes(app.app);
    expect(routes.length).toBeGreaterThanOrEqual(15);
    for (const route of routes) {
      const url = route.path.replace(/:id|:membershipId/g, randomUUID());
      const denied = await request(app.http)
        [route.method](url)
        .set('Authorization', `Bearer ${trainerToken}`)
        .send({});
      expect(denied.status, `${route.method} ${route.path}`).toBe(403);
      expect(denied.body.code).toBe('FORBIDDEN');
      const anonymous = await request(app.http)[route.method](url).send({});
      expect(anonymous.status, `${route.method} ${route.path}`).toBe(401);
    }
  });

  it('lists the tenants with counts, searches, and pages with a cursor', async () => {
    await insertClient(db, tenantId, trainerUserId, { status: 'ACTIVE' });
    await insertClient(db, tenantId, trainerUserId, { status: 'INACTIVE' });
    const page = await request(app.http)
      .get('/v1/admin/tenants')
      .query({ q: 'Trainer', limit: 1 })
      .set(asAdmin())
      .expect(200);
    expect(page.body.items).toHaveLength(1);
    const found = (page.body.items as { id: string }[]).find((t) => t.id === tenantId);
    const all = await request(app.http)
      .get('/v1/admin/tenants')
      .query({ plan: 'FREE', limit: 100 })
      .set(asAdmin())
      .expect(200);
    const row = (
      all.body.items as { id: string; activeClients: number; memberCount: number }[]
    ).find((t) => t.id === tenantId);
    expect(row).toMatchObject({ activeClients: 1, memberCount: 2 });
    expect(found ?? row).toBeDefined();
    if (page.body.nextCursor) {
      const next = await request(app.http)
        .get('/v1/admin/tenants')
        .query({ q: 'Trainer', limit: 1, cursor: page.body.nextCursor })
        .set(asAdmin())
        .expect(200);
      expect(next.body.items[0]?.id).not.toBe(page.body.items[0].id);
    }
    const detail = await request(app.http)
      .get(`/v1/admin/tenants/${tenantId}`)
      .set(asAdmin())
      .expect(200);
    expect(detail.body.members).toHaveLength(1);
    expect(detail.body.members[0].roleKeys).toEqual(['TENANT_OWNER', 'TRAINER']);
    expect(detail.body.members[0].userId).toBe(trainerUserId);
    const reads = await db.owner.auditLog.count({
      where: { actorId: admin.userId, action: { in: ['admin.tenants.read', 'admin.tenant.read'] } },
    });
    expect(reads).toBeGreaterThanOrEqual(3);
    await request(app.http).get(`/v1/admin/tenants/${randomUUID()}`).set(asAdmin()).expect(404);
  });

  it('changes the plan with a reason and writes admin.tenant.plan in the same transaction', async () => {
    const short = await request(app.http)
      .put(`/v1/admin/tenants/${tenantId}/plan`)
      .set(asAdmin())
      .send({ plan: 'PRO', reason: 'x' })
      .expect(400);
    expect(short.body.code).toBe('VALIDATION_FAILED');
    const changed = await request(app.http)
      .put(`/v1/admin/tenants/${tenantId}/plan`)
      .set(asAdmin())
      .send({ plan: 'PRO', reason: 'Paid by bank transfer, invoice 1234' })
      .expect(200);
    expect(changed.body.plan).toBe('PRO');
    const audit = await db.owner.auditLog.findFirst({
      where: { action: 'admin.tenant.plan', targetId: tenantId },
    });
    expect(audit).toMatchObject({
      tenantId,
      actorId: admin.userId,
      reason: 'FREE->PRO: Paid by bank transfer, invoice 1234',
    });
  });

  it('RN05: access with reason writes the audit row, the token opens the tenant routes, and each request is audited', async () => {
    const client = await insertClient(db, tenantId, trainerUserId, { name: 'Acesso Suporte' });
    const access = await request(app.http)
      .post(`/v1/admin/tenants/${tenantId}/access`)
      .set(asAdmin())
      .send({ reason: 'Ticket 42: the trainer cannot open the client link' })
      .expect(201);
    expect(access.body).toMatchObject({
      tenantId,
      expiresIn: 1800,
      tenantName: expect.any(String),
    });
    const accessAudit = await db.owner.auditLog.findUniqueOrThrow({
      where: { id: access.body.auditId },
    });
    expect(accessAudit).toMatchObject({
      action: 'admin.tenant.access',
      tenantId,
      targetId: tenantId,
      actorId: admin.userId,
      reason: 'Ticket 42: the trainer cannot open the client link',
    });
    expect(new Date(access.body.expiresAt).getTime() - Date.now()).toBeGreaterThan(29 * 60 * 1000);

    const support = { Authorization: `Bearer ${access.body.accessToken}` };
    const me = await request(app.http).get('/v1/auth/me').set(support).expect(200);
    expect(me.body.tenantId).toBe(tenantId);
    expect(me.body.permissions).toContain('client:read:tenant');
    expect(me.body.permissions).not.toContain('platform:tenants:read');

    const link = await request(app.http)
      .post(`/v1/clients/${client.id}/link`)
      .set(support)
      .expect(201);
    expect(link.body.url).toBeTypeOf('string');
    const requests = await db.owner.auditLog.findMany({
      where: { action: 'admin.tenant.request', actorId: admin.userId, tenantId },
      select: { reason: true, targetId: true },
    });
    expect(requests.map((r) => r.reason)).toEqual(
      expect.arrayContaining(['GET /v1/auth/me', `POST /v1/clients/${client.id}/link`]),
    );
    expect(requests.every((r) => r.targetId === tenantId)).toBe(true);

    // The impersonation token has no platform permission and a tenant token is not an admin token.
    await request(app.http).get('/v1/admin/tenants').set(support).expect(403);
    // A token with the claim but without the audit row is refused.
    const { TokenService } = await import('../../src/auth/token.service.js');
    const forged = await app.app.get(TokenService).signAccessToken({
      sub: admin.userId,
      tenantId,
      roleIds: [],
      impersonation: {
        auditId: randomUUID(),
        reason: 'forged',
        expiresAt: new Date(Date.now() + 60_000).toISOString(),
      },
    });
    const refused = await request(app.http)
      .get('/v1/auth/me')
      .set('Authorization', `Bearer ${forged.token}`)
      .expect(403);
    expect(refused.body.code).toBe('FORBIDDEN');
  });

  it('PLATFORM_SUPPORT lists tenants and requests access, but cannot change plans, users, or config', async () => {
    const created = await request(app.http)
      .post('/v1/admin/users')
      .set(asAdmin())
      .send({
        name: 'Suporte Um',
        email: 'support-1@test.local',
        password: 'SupportPassword123!',
        roleKey: 'PLATFORM_SUPPORT',
      })
      .expect(201);
    expect(created.body.roleKeys).toEqual(['PLATFORM_SUPPORT']);
    expect(created.body.mfaEnabled).toBe(false);
    const support = await loginPlatform(app.http, 'support-1@test.local', 'SupportPassword123!');
    await request(app.http).get('/v1/admin/tenants').set(asAdmin(support.accessToken)).expect(200);
    await request(app.http)
      .post(`/v1/admin/tenants/${tenantId}/access`)
      .set(asAdmin(support.accessToken))
      .send({ reason: 'Support ticket 7: check the plan limit' })
      .expect(201);
    const denied: { method: 'get' | 'put'; path: string; body?: object }[] = [
      {
        method: 'put',
        path: `/v1/admin/tenants/${tenantId}/plan`,
        body: { plan: 'START', reason: 'not allowed' },
      },
      { method: 'get', path: '/v1/admin/users' },
      { method: 'get', path: '/v1/admin/config' },
      { method: 'get', path: '/v1/admin/exercise-library' },
    ];
    for (const call of denied) {
      const response = await request(app.http)
        [call.method](call.path)
        .set(asAdmin(support.accessToken))
        .send(call.body ?? {});
      expect(response.status, `${call.method} ${call.path}`).toBe(403);
    }
    await request(app.http).get('/v1/admin/audit').set(asAdmin(support.accessToken)).expect(200);
    // The support user logs in again with the code only (MFA is now enabled).
    const again = await loginPlatform(
      app.http,
      'support-1@test.local',
      'SupportPassword123!',
      support.secret,
    );
    expect(again.userId).toBe(support.userId);
  });

  it('RN37: a config change applies the new limit and reads back', async () => {
    // The dashboard reads the cached platform config. The save must remove the cached value (A5).
    const tenantUser = await registerTrainer(app.http, 'config-cache');
    const dashboardOf = () =>
      request(app.http)
        .get('/v1/dashboard')
        .set({ Authorization: `Bearer ${tenantUser.accessToken}` })
        .expect(200);
    expect((await dashboardOf()).body.planLimit).toBe(5);
    const current = await request(app.http).get('/v1/admin/config').set(asAdmin()).expect(200);
    expect(current.body.planLimits.FREE).toBe(5);
    const invalid = await request(app.http)
      .put('/v1/admin/config')
      .set(asAdmin())
      .send({ ...current.body, planLimits: { ...current.body.planLimits, FREE: -1 } })
      .expect(400);
    expect(invalid.body.code).toBe('VALIDATION_FAILED');
    const next = {
      planLimits: { ...current.body.planLimits, FREE: 2, STUDIO: null },
      termsVersion: '2026-11',
    };
    const updated = await request(app.http)
      .put('/v1/admin/config')
      .set(asAdmin())
      .send(next)
      .expect(200);
    // Patch 2: a request without `planPrices` keeps the stored prices (the defaults here).
    expect(updated.body).toEqual({ ...next, planPrices: DEFAULT_PLAN_PRICES });
    const read = await request(app.http).get('/v1/admin/config').set(asAdmin()).expect(200);
    expect(read.body.planLimits.FREE).toBe(2);
    expect((await dashboardOf()).body.planLimit).toBe(2);
    const row = await db.owner.platformConfig.findUniqueOrThrow({ where: { key: 'default' } });
    expect(row.value).toEqual({ ...next, planPrices: DEFAULT_PLAN_PRICES });
    const audit = await db.owner.auditLog.findFirst({ where: { action: 'admin.config.change' } });
    expect(audit?.actorId).toBe(admin.userId);
    expect(audit?.reason).toContain('"FREE":2');
  });

  it('creates platform users, lists them, and keeps the last PLATFORM_ADMIN', async () => {
    const duplicate = await request(app.http)
      .post('/v1/admin/users')
      .set(asAdmin())
      .send({
        name: 'Dup',
        email: inject('pgTest').adminEmail,
        password: 'AnotherPassword123!',
        roleKey: 'PLATFORM_ADMIN',
      })
      .expect(409);
    expect(duplicate.body.code).toBe('CONFLICT');

    const list = await request(app.http)
      .get('/v1/admin/users')
      .query({ q: 'admin@test' })
      .set(asAdmin())
      .expect(200);
    const me = (
      list.body.items as { id: string; memberships: { id: string; roleKey: string }[] }[]
    ).find((u) => u.id === admin.userId);
    expect(me?.memberships.map((m) => m.roleKey)).toEqual(['PLATFORM_ADMIN']);
    const myMembership = me!.memberships[0]!;

    const last = await request(app.http)
      .delete(`/v1/admin/users/${admin.userId}/memberships/${myMembership.id}`)
      .set(asAdmin())
      .expect(409);
    expect(last.body.code).toBe('CONFLICT');

    const second = await request(app.http)
      .post('/v1/admin/users')
      .set(asAdmin())
      .send({
        name: 'Admin Dois',
        email: 'admin-2@test.local',
        password: 'SecondAdmin123!',
        roleKey: 'PLATFORM_ADMIN',
      })
      .expect(201);
    const secondMembership = second.body.memberships[0].id as string;
    await request(app.http)
      .delete(`/v1/admin/users/${second.body.id}/memberships/${secondMembership}`)
      .set(asAdmin())
      .expect(204);
    await request(app.http)
      .delete(`/v1/admin/users/${second.body.id}/memberships/${secondMembership}`)
      .set(asAdmin())
      .expect(404);
    const byTenant = await request(app.http)
      .get('/v1/admin/users')
      .query({ tenantId })
      .set(asAdmin())
      .expect(200);
    expect(byTenant.body.items.map((u: { id: string }) => u.id)).toEqual([trainerUserId]);
    const audits = await db.owner.auditLog.findMany({
      where: { action: { in: ['admin.user.create', 'admin.user.membership.remove'] } },
    });
    expect(audits.length).toBeGreaterThanOrEqual(3);
  });

  it('R-A2: the search of the platform library also matches the English name', async () => {
    const row = await db.owner.exercise.create({
      data: { tenantId: null, name: 'Remada baixa (R-A2)', nameEn: 'Seated Cable Row Zq' },
    });
    const list = await request(app.http)
      .get('/v1/admin/exercise-library')
      .query({ q: 'CABLE ROW zq' })
      .set(asAdmin())
      .expect(200);
    expect(list.body.items.map((e: { id: string }) => e.id)).toEqual([row.id]);
    // The other tests count the platform rows.
    await db.owner.exercise.delete({ where: { id: row.id } });
  });

  it('patch 2: the library search ignores accents, filters by bodyPart, and the save keeps or clears it', async () => {
    const row = await db.owner.exercise.create({
      data: { tenantId: null, name: 'Rosca martelo (P2)', nameEn: 'Hammer Curl Çq' },
    });
    // A tenant row with the same name never appears in the platform library.
    const tenantRow = await db.owner.exercise.create({
      data: { tenantId, name: 'Rosca martelo (P2) do tenant', bodyPart: 'UPPER_ARMS' },
    });
    const ids = async (query: Record<string, string>) => {
      const response = await request(app.http)
        .get('/v1/admin/exercise-library')
        .query(query)
        .set(asAdmin())
        .expect(200);
      return response.body.items.map((e: { id: string }) => e.id) as string[];
    };
    expect(await ids({ q: 'hammer curl cq' })).toEqual([row.id]);
    expect(await ids({ q: 'RÔSCA MARTELO' })).toEqual([row.id]);
    expect(await ids({ bodyPart: 'CORE' })).toHaveLength(2);

    const saved = await request(app.http)
      .put(`/v1/admin/exercise-library/${row.id}`)
      .set(asAdmin())
      .send({ name: 'Rosca martelo (P2)', bodyPart: 'UPPER_ARMS' })
      .expect(200);
    expect(saved.body.bodyPart).toBe('UPPER_ARMS');
    expect(await ids({ bodyPart: 'UPPER_ARMS' })).toEqual([row.id]);
    expect(await ids({ bodyPart: 'UPPER_ARMS', q: 'abdominal' })).toEqual([]);
    const kept = await request(app.http)
      .put(`/v1/admin/exercise-library/${row.id}`)
      .set(asAdmin())
      .send({ name: 'Rosca martelo (P2)' })
      .expect(200);
    expect(kept.body.bodyPart).toBe('UPPER_ARMS');
    const cleared = await request(app.http)
      .put(`/v1/admin/exercise-library/${row.id}`)
      .set(asAdmin())
      .send({ name: 'Rosca martelo (P2)', bodyPart: null })
      .expect(200);
    expect(cleared.body.bodyPart).toBeNull();
    const created = await request(app.http)
      .post('/v1/admin/exercise-library')
      .set(asAdmin())
      .send({ name: 'Panturrilha em pé (P2)', bodyPart: 'LOWER_LEGS' })
      .expect(201);
    expect(created.body.bodyPart).toBe('LOWER_LEGS');
    await request(app.http)
      .get('/v1/admin/exercise-library')
      .query({ bodyPart: 'NECK' })
      .set(asAdmin())
      .expect(400);
    // The other tests count the platform rows.
    await db.owner.exercise.deleteMany({
      where: { id: { in: [row.id, tenantRow.id, created.body.id] } },
    });
  });

  it('edits the platform library and imports the RepDB sample file', async () => {
    const list = await request(app.http)
      .get('/v1/admin/exercise-library')
      .query({ q: 'Abdominal', limit: 5 })
      .set(asAdmin())
      .expect(200);
    const wheel = (list.body.items as { id: string; name: string; tenantId: null }[]).find(
      (e) => e.name === 'Abdominal com roda',
    );
    expect(wheel?.tenantId).toBeNull();
    const edited = await request(app.http)
      .put(`/v1/admin/exercise-library/${wheel!.id}`)
      .set(asAdmin())
      .send({ name: 'Abdominal com roda (editado)', primaryMuscles: ['ABDOMINALS'], active: false })
      .expect(200);
    expect(edited.body).toMatchObject({ name: 'Abdominal com roda (editado)', active: false });
    // The save does not send a description, so the stored pt-BR description stays.
    expect(edited.body.description).toMatch(/^Exercício de core/);
    const hidden = await request(app.http)
      .get('/v1/admin/exercise-library')
      .query({ q: 'editado' })
      .set(asAdmin())
      .expect(200);
    expect(hidden.body.items).toHaveLength(0);
    const shown = await request(app.http)
      .get('/v1/admin/exercise-library')
      .query({ q: 'editado', includeInactive: 'true' })
      .set(asAdmin())
      .expect(200);
    expect(shown.body.items).toHaveLength(1);

    const tenantExercise = await db.owner.exercise.create({
      data: { tenantId, name: 'Exercício do tenant' },
      select: { id: true },
    });
    await request(app.http)
      .put(`/v1/admin/exercise-library/${tenantExercise.id}`)
      .set(asAdmin())
      .send({ name: 'Hacked' })
      .expect(404);

    const created = await request(app.http)
      .post('/v1/admin/exercise-library')
      .set(asAdmin())
      .send({ name: 'Novo exercício da plataforma', equipment: 'BARBELL' })
      .expect(201);
    expect(created.body.tenantId).toBeNull();

    const imported = await request(app.http)
      .post('/v1/admin/exercise-library/import')
      .set(asAdmin())
      .expect(200);
    expect(imported.body).toMatchObject({ total: 6, imported: 6, rejected: 0, unmappedValues: {} });
    // The import re-applies the base: the edited name returns, the row stays inactive.
    const restored = await db.owner.exercise.findUniqueOrThrow({ where: { id: wheel!.id } });
    expect(restored.name).toBe('Abdominal com roda');
    expect(restored.active).toBe(false);
    const count = await db.owner.exercise.count({ where: { tenantId: null } });
    expect(count).toBe(7);
    const audit = await db.owner.auditLog.findFirst({ where: { action: 'admin.exercise.import' } });
    expect(audit?.actorId).toBe(admin.userId);
  });

  it('A12: a failed audit insert rolls back the library write (create, save, import)', async () => {
    const { AuditService } = await import('../../src/audit/audit.service.js');
    const audit = app.app.get(AuditService);
    const sample = await db.owner.exercise.findFirstOrThrow({
      where: { tenantId: null, source: { not: null } },
    });
    await request(app.http)
      .put(`/v1/admin/exercise-library/${sample.id}`)
      .set(asAdmin())
      .send({ name: 'Nome antes da falha', primaryMuscles: sample.primaryMuscles })
      .expect(200);
    const original = audit.record.bind(audit);
    const spy = vi.spyOn(audit, 'record').mockImplementation(async (entry, tx) => {
      if (entry.action.startsWith('admin.exercise.') && !entry.action.endsWith('.read')) {
        throw new Error('audit insert failed');
      }
      return original(entry, tx);
    });
    try {
      await request(app.http)
        .post('/v1/admin/exercise-library')
        .set(asAdmin())
        .send({ name: 'Exercício sem auditoria' })
        .expect(500);
      await request(app.http)
        .put(`/v1/admin/exercise-library/${sample.id}`)
        .set(asAdmin())
        .send({ name: 'Nome sem auditoria', primaryMuscles: sample.primaryMuscles })
        .expect(500);
      await request(app.http).post('/v1/admin/exercise-library/import').set(asAdmin()).expect(500);
    } finally {
      spy.mockRestore();
    }
    expect(await db.owner.exercise.count({ where: { name: 'Exercício sem auditoria' } })).toBe(0);
    // Neither the failed save nor the failed import changed the row.
    const row = await db.owner.exercise.findUniqueOrThrow({ where: { id: sample.id } });
    expect(row.name).toBe('Nome antes da falha');
  });

  it('saves a new version of the platform anamnesis template', async () => {
    const current = await request(app.http)
      .get('/v1/admin/anamnesis-template')
      .set(asAdmin())
      .expect(200);
    expect(current.body.version).toBe(1);
    const invalid = await request(app.http)
      .put('/v1/admin/anamnesis-template')
      .set(asAdmin())
      .send({ schema: { sections: [] } })
      .expect(400);
    expect(invalid.body.code).toBe('VALIDATION_FAILED');
    const saved = await request(app.http)
      .put('/v1/admin/anamnesis-template')
      .set(asAdmin())
      .send({
        schema: {
          sections: [
            {
              id: 'goals',
              title: 'Objetivos',
              questions: [{ id: 'goals.primary', label: 'Objetivo principal', type: 'TEXT' }],
            },
          ],
        },
      })
      .expect(200);
    expect(saved.body).toMatchObject({ version: 2, tenantId: null, name: current.body.name });
    const latest = await request(app.http)
      .get('/v1/admin/anamnesis-template')
      .set(asAdmin())
      .expect(200);
    expect(latest.body.id).toBe(saved.body.id);
    expect(await db.owner.anamnesisTemplate.count({ where: { tenantId: null } })).toBe(2);
  });

  it('lists the audit log with filters and a cursor', async () => {
    const byTenant = await request(app.http)
      .get('/v1/admin/audit')
      .query({ tenantId, limit: 2 })
      .set(asAdmin())
      .expect(200);
    expect(byTenant.body.items).toHaveLength(2);
    expect(byTenant.body.items.every((e: { tenantId: string }) => e.tenantId === tenantId)).toBe(
      true,
    );
    expect(byTenant.body.nextCursor).toBeTypeOf('string');
    const next = await request(app.http)
      .get('/v1/admin/audit')
      .query({ tenantId, limit: 2, cursor: byTenant.body.nextCursor })
      .set(asAdmin())
      .expect(200);
    expect(next.body.items[0].id).not.toBe(byTenant.body.items[0].id);
    const byAction = await request(app.http)
      .get('/v1/admin/audit')
      .query({ action: 'admin.tenant.access' })
      .set(asAdmin())
      .expect(200);
    expect(byAction.body.items.length).toBeGreaterThanOrEqual(2);
    expect(
      byAction.body.items.every((e: { action: string }) => e.action === 'admin.tenant.access'),
    ).toBe(true);
    const future = await request(app.http)
      .get('/v1/admin/audit')
      .query({ from: new Date(Date.now() + 60_000).toISOString() })
      .set(asAdmin())
      .expect(200);
    expect(future.body.items).toHaveLength(0);
    const bad = await request(app.http)
      .get('/v1/admin/audit')
      .query({ from: 'yesterday' })
      .set(asAdmin())
      .expect(400);
    expect(bad.body.code).toBe('VALIDATION_FAILED');
  });

  it('answers the operations stats', async () => {
    const stats = await request(app.http).get('/v1/admin/stats').set(asAdmin()).expect(200);
    expect(stats.body.tenantsByPlan.PRO).toBeGreaterThanOrEqual(1);
    expect(stats.body.users).toBeGreaterThanOrEqual(3);
    expect(stats.body.activeClients).toBeGreaterThanOrEqual(2);
    expect(stats.body.sessionsLast24h).toBe(0);
  });
});
