import { SYSTEM_ROLES } from '@personallife/authz';
import type { SystemRoleKey } from '@personallife/authz';
import { DEFAULT_PLAN_PRICES, PlatformPlanCatalog } from '@personallife/contracts';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createTestApp, createTestDatabase, registerTrainer } from './harness';
import type { TestApp, TestDatabase, TrainerSession } from './harness';

/**
 * Patch 2 (sections 1.3 and 16.2, RN43): the admin edits the plan prices, and a trainer reads the plan
 * catalog. `PlatformPlansModule` loads next to `AppModule` until the orchestrator wires it.
 */
describe('platform plan prices (RN43)', () => {
  let db: TestDatabase;
  let app: TestApp;
  let trainerA: TrainerSession;
  let trainerB: TrainerSession;
  const tokens = new Map<SystemRoleKey, string>();

  beforeAll(async () => {
    db = await createTestDatabase();
    app = await createTestApp(db, {
      modules: async () => [
        (await import('../../src/platform-plans/platform-plans.module.js')).PlatformPlansModule,
      ],
    });
    trainerA = await registerTrainer(app.http, 'plans-a');
    trainerB = await registerTrainer(app.http, 'plans-b');
    const { TokenService } = await import('../../src/auth/token.service.js');
    const tokenService = app.app.get(TokenService);
    const admin = await db.owner.user.findFirstOrThrow({ where: { email: 'admin@test.local' } });
    for (const key of Object.keys(SYSTEM_ROLES) as SystemRoleKey[]) {
      const role = await db.owner.role.findFirstOrThrow({ where: { tenantId: null, key } });
      const platform = SYSTEM_ROLES[key].scope === 'PLATFORM';
      const signed = await tokenService.signAccessToken({
        sub: platform ? admin.id : trainerA.userId,
        tenantId: platform ? null : trainerA.tenantId,
        roleIds: [role.id],
      });
      tokens.set(key, signed.token);
    }
  });

  afterAll(async () => {
    await app.close();
    await db.drop();
  });

  const bearer = (token: string) => ({ Authorization: `Bearer ${token}` });
  const asAdmin = () => bearer(tokens.get('PLATFORM_ADMIN')!);
  const catalogOf = async (session: TrainerSession) => {
    const response = await request(app.http)
      .get('/v1/platform/plans')
      .set(bearer(session.accessToken))
      .expect(200);
    return PlatformPlanCatalog.parse(response.body);
  };

  it('answers the four plans in order with the default limits and prices', async () => {
    const catalog = await catalogOf(trainerA);
    expect(catalog).toEqual({
      plans: [
        { plan: 'FREE', clientLimit: 5, priceCents: 0 },
        { plan: 'START', clientLimit: 20, priceCents: null },
        { plan: 'PRO', clientLimit: 60, priceCents: null },
        { plan: 'STUDIO', clientLimit: null, priceCents: null },
      ],
      currentPlan: 'FREE',
    });
  });

  it('shows the plan of the tenant of the session only, and no data of other tenants', async () => {
    await db.owner.tenant.update({ where: { id: trainerB.tenantId }, data: { plan: 'PRO' } });
    const a = await request(app.http)
      .get('/v1/platform/plans')
      .set(bearer(trainerA.accessToken))
      .expect(200);
    expect(a.body.currentPlan).toBe('FREE');
    expect((await catalogOf(trainerB)).currentPlan).toBe('PRO');
    // The answer has only the catalog keys: no tenant id, no tenant name, no counts.
    expect(Object.keys(a.body).sort()).toEqual(['currentPlan', 'plans']);
    for (const plan of a.body.plans as object[]) {
      expect(Object.keys(plan).sort()).toEqual(['clientLimit', 'plan', 'priceCents']);
    }
    const text = JSON.stringify(a.body);
    expect(text).not.toContain(trainerB.tenantId);
    expect(text).not.toContain(trainerA.tenantId);
  });

  it('changes the prices, keeps them when planPrices is absent, and writes the audit rows', async () => {
    const current = await request(app.http).get('/v1/admin/config').set(asAdmin()).expect(200);
    expect(current.body.planPrices).toEqual(DEFAULT_PLAN_PRICES);
    const planPrices = { FREE: 0, START: 4990, PRO: 123_456, STUDIO: null };
    const changed = await request(app.http)
      .put('/v1/admin/config')
      .set(asAdmin())
      .send({ ...current.body, planPrices })
      .expect(200);
    expect(changed.body.planPrices).toEqual(planPrices);
    // The save clears the cache: the trainer sees the new prices now, not after the TTL.
    const catalog = await catalogOf(trainerA);
    expect(catalog.plans.map((p) => p.priceCents)).toEqual([0, 4990, 123_456, null]);

    // An old admin page sends no `planPrices`: the stored prices stay.
    const kept = await request(app.http)
      .put('/v1/admin/config')
      .set(asAdmin())
      .send({
        planLimits: { ...current.body.planLimits, START: 25 },
        termsVersion: current.body.termsVersion,
      })
      .expect(200);
    expect(kept.body.planPrices).toEqual(planPrices);
    expect(kept.body.planLimits.START).toBe(25);
    const row = await db.owner.platformConfig.findUniqueOrThrow({ where: { key: 'default' } });
    expect((row.value as { planPrices: unknown }).planPrices).toEqual(planPrices);
    const after = await catalogOf(trainerA);
    expect(after.plans[1]).toEqual({ plan: 'START', clientLimit: 25, priceCents: 4990 });

    const audits = await db.owner.auditLog.findMany({
      where: { action: 'admin.config.change' },
      orderBy: { createdAt: 'asc' },
    });
    expect(audits).toHaveLength(2);
    expect(audits[0]!.reason).toContain('"START":null');
    expect(audits[0]!.reason).toContain('"START":4990');
    expect(audits[1]!.reason).toContain('"planPrices":{"FREE":0,"START":4990,"PRO":123456');
    expect(audits.every((audit) => audit.tenantId === null)).toBe(true);
  });

  it('refuses a negative price, a price above R$ 100.000,00, and a decimal value of centavos', async () => {
    const current = await request(app.http).get('/v1/admin/config').set(asAdmin()).expect(200);
    for (const START of [-1, 10_000_001, 49.9, '4990']) {
      const refused = await request(app.http)
        .put('/v1/admin/config')
        .set(asAdmin())
        .send({ ...current.body, planPrices: { ...current.body.planPrices, START } })
        .expect(400);
      expect(refused.body.code, String(START)).toBe('VALIDATION_FAILED');
    }
    const max = await request(app.http)
      .put('/v1/admin/config')
      .set(asAdmin())
      .send({ ...current.body, planPrices: { ...current.body.planPrices, STUDIO: 10_000_000 } })
      .expect(200);
    expect(max.body.planPrices.STUDIO).toBe(10_000_000);
  });

  describe('authorization rows (section 5.3)', () => {
    const ROWS: { key: SystemRoleKey; plans: number; config: number }[] = [
      { key: 'PLATFORM_ADMIN', plans: 403, config: 200 },
      { key: 'PLATFORM_SUPPORT', plans: 403, config: 403 },
      { key: 'TENANT_OWNER', plans: 200, config: 403 },
      { key: 'TRAINER', plans: 200, config: 403 },
    ];

    it.each(ROWS)('$key: GET /v1/platform/plans -> $plans', async ({ key, plans }) => {
      const response = await request(app.http)
        .get('/v1/platform/plans')
        .set(bearer(tokens.get(key)!));
      expect(response.status).toBe(plans);
      if (plans === 403) expect(response.body.code).toBe('FORBIDDEN');
    });

    it.each(ROWS)('$key: PUT /v1/admin/config with prices -> $config', async ({ key, config }) => {
      const before = await db.owner.platformConfig.findUnique({ where: { key: 'default' } });
      const current = await request(app.http).get('/v1/admin/config').set(asAdmin()).expect(200);
      const response = await request(app.http)
        .put('/v1/admin/config')
        .set(bearer(tokens.get(key)!))
        .send({ ...current.body, planPrices: { ...current.body.planPrices, PRO: 7777 } });
      expect(response.status).toBe(config);
      if (config === 403) {
        expect(response.body.code).toBe('FORBIDDEN');
        const after = await db.owner.platformConfig.findUnique({ where: { key: 'default' } });
        expect(after?.value).toEqual(before?.value);
      }
    });

    it('answers 401 without a token', async () => {
      await request(app.http).get('/v1/platform/plans').expect(401);
      await request(app.http).put('/v1/admin/config').send({}).expect(401);
    });
  });
});
