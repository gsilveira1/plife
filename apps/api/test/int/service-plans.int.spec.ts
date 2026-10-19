import { setTimeout as sleep } from 'node:timers/promises';
import type { PoolClient } from 'pg';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { Clock } from '../../src/common/clock';
import { todayIn } from '../../src/service-plans/plan-rules';
import { createTestApp, createTestDatabase, insertClient, registerTrainer } from './harness';
import type { TestApp, TestDatabase, TrainerSession } from './harness';

class FakeClock extends Clock {
  offsetMs = 0;
  override now(): Date {
    return new Date(Date.now() + this.offsetMs);
  }
}

const auth = (token: string) => ({ Authorization: `Bearer ${token}` });

interface PlanBody {
  id: string;
  name: string;
  priceCents: number;
  period: string;
  active: boolean;
  activeClients: number;
  version: number;
}

interface PeriodBody {
  id: string;
  planId: string;
  planName: string;
  priceCents: number;
  period: string;
  startsOn: string;
  endsOn: string | null;
  assignedById: string | null;
}

interface HistoryBody {
  current: PeriodBody | null;
  history: PeriodBody[];
}

describe('service plans (section 16.1, RN44 to RN47)', () => {
  let db: TestDatabase;
  let app: TestApp;
  let owner: TrainerSession;
  let otherTenant: TrainerSession;
  let colleague: { userId: string; token: string };
  const clock = new FakeClock();
  const today = () => todayIn(clock.now());

  async function createPlan(
    token: string,
    body: Record<string, unknown>,
    expected = 201,
  ): Promise<PlanBody> {
    const response = await request(app.http)
      .post('/v1/service-plans')
      .set(auth(token))
      .send({ priceCents: 30_000, period: 'MONTHLY', ...body })
      .expect(expected);
    return response.body as PlanBody;
  }

  async function assign(
    token: string,
    clientId: string,
    body: Record<string, unknown>,
    expected = 200,
  ): Promise<request.Response> {
    return request(app.http)
      .put(`/v1/clients/${clientId}/service-plan`)
      .set(auth(token))
      .send(body)
      .expect(expected);
  }

  async function historyOf(token: string, clientId: string, expected = 200): Promise<HistoryBody> {
    const response = await request(app.http)
      .get(`/v1/clients/${clientId}/service-plan`)
      .set(auth(token))
      .expect(expected);
    return response.body as HistoryBody;
  }

  async function getPlan(token: string, id: string): Promise<PlanBody> {
    const response = await request(app.http)
      .get(`/v1/service-plans/${id}`)
      .set(auth(token))
      .expect(200);
    return response.body as PlanBody;
  }

  /** A TRAINER-only colleague in the tenant of `owner` (`:own` scope, section 5.3). */
  async function createColleague(): Promise<{ userId: string; token: string }> {
    const user = await db.owner.user.create({
      data: {
        email: `plans-colleague-${Date.now()}@test.local`,
        name: 'Colega',
        passwordHash: 'x',
      },
    });
    const trainerRole = await db.owner.role.findFirstOrThrow({
      where: { tenantId: null, key: 'TRAINER' },
    });
    await db.owner.membership.create({
      data: { userId: user.id, tenantId: owner.tenantId, roleId: trainerRole.id },
    });
    const { TokenService } = await import('../../src/auth/token.service.js');
    const signed = await app.app.get(TokenService).signAccessToken({
      sub: user.id,
      tenantId: owner.tenantId,
      roleIds: [trainerRole.id],
    });
    return { userId: user.id, token: signed.token };
  }

  beforeAll(async () => {
    db = await createTestDatabase();
    app = await createTestApp(db, {
      override: (builder) => builder.overrideProvider(Clock).useValue(clock),
      // Until the orchestrator wires the module into `app.module.ts`.
      modules: async () => [
        (await import('../../src/service-plans/service-plans.module.js')).ServicePlansModule,
      ],
    });
    owner = await registerTrainer(app.http, 'plans-owner');
    otherTenant = await registerTrainer(app.http, 'plans-other');
    colleague = await createColleague();
  });

  afterAll(async () => {
    await app.close();
    await db.drop();
  });

  describe('plan CRUD (RN44)', () => {
    it('creates a plan and refuses a second plan with the same name (409 CONFLICT)', async () => {
      const created = await createPlan(owner.accessToken, {
        name: 'Consultoria mensal',
        description: 'Treino online com ajustes mensais',
      });
      expect(created).toMatchObject({
        name: 'Consultoria mensal',
        priceCents: 30_000,
        period: 'MONTHLY',
        active: true,
        activeClients: 0,
        version: 1,
      });
      const duplicate = await request(app.http)
        .post('/v1/service-plans')
        .set(auth(owner.accessToken))
        .send({ name: 'Consultoria mensal', priceCents: 1, period: 'MONTHLY' })
        .expect(409);
      expect(duplicate.body.code).toBe('CONFLICT');
      // The same name in another tenant is a different plan.
      await createPlan(otherTenant.accessToken, { name: 'Consultoria mensal' });
    });

    it('validates the body with the contract (400)', async () => {
      const response = await request(app.http)
        .post('/v1/service-plans')
        .set(auth(owner.accessToken))
        .send({ name: 'X', priceCents: -1, period: 'WEEKLY' })
        .expect(400);
      expect(response.body.code).toBe('VALIDATION_FAILED');
    });

    it('replays a create with the same Idempotency-Key', async () => {
      const key = `plans-${Date.now()}`;
      const body = { name: 'Plano idempotente', priceCents: 10_000, period: 'YEARLY' };
      const first = await request(app.http)
        .post('/v1/service-plans')
        .set(auth(owner.accessToken))
        .set('Idempotency-Key', key)
        .send(body)
        .expect(201);
      const replay = await request(app.http)
        .post('/v1/service-plans')
        .set(auth(owner.accessToken))
        .set('Idempotency-Key', key)
        .send(body)
        .expect(201);
      expect(replay.headers['idempotency-replayed']).toBe('true');
      expect(replay.body.id).toBe(first.body.id);
      const rows = await db.owner.servicePlan.count({
        where: { tenantId: owner.tenantId, name: 'Plano idempotente' },
      });
      expect(rows).toBe(1);
    });

    it('lists by name with a keyset cursor, `q`, and `includeInactive`', async () => {
      for (const name of ['Zeta treino', 'Alfa treino', 'Beta treino']) {
        await createPlan(owner.accessToken, { name });
      }
      const inactive = await createPlan(owner.accessToken, { name: 'Gama treino' });
      await request(app.http)
        .patch(`/v1/service-plans/${inactive.id}`)
        .set(auth(owner.accessToken))
        .send({ version: inactive.version, active: false })
        .expect(200);

      const names: string[] = [];
      let cursor: string | null = null;
      do {
        const response: request.Response = await request(app.http)
          .get('/v1/service-plans')
          .query({ q: 'treino', limit: 2, ...(cursor ? { cursor } : {}) })
          .set(auth(owner.accessToken))
          .expect(200);
        names.push(...(response.body.items as PlanBody[]).map((p) => p.name));
        cursor = response.body.nextCursor as string | null;
      } while (cursor);
      expect(names).toEqual(['Alfa treino', 'Beta treino', 'Zeta treino']);

      const all = await request(app.http)
        .get('/v1/service-plans')
        .query({ q: 'TREINO', includeInactive: 'true' })
        .set(auth(owner.accessToken))
        .expect(200);
      expect((all.body.items as PlanBody[]).map((p) => p.name)).toEqual([
        'Alfa treino',
        'Beta treino',
        'Gama treino',
        'Zeta treino',
      ]);
    });

    it('refuses a cursor with a valid shape and an id that is not a UUID with 400', async () => {
      const cursor = Buffer.from(JSON.stringify({ n: 'Alfa', i: 'not-a-uuid' })).toString(
        'base64url',
      );
      const response = await request(app.http)
        .get('/v1/service-plans')
        .query({ cursor })
        .set(auth(owner.accessToken))
        .expect(400);
      expect(response.body.code).toBe('VALIDATION_FAILED');
    });

    it('refuses an unreadable cursor with 400', async () => {
      const response = await request(app.http)
        .get('/v1/service-plans')
        .query({ cursor: 'not-a-cursor' })
        .set(auth(owner.accessToken))
        .expect(400);
      expect(response.body.code).toBe('VALIDATION_FAILED');
    });

    it('updates with an optimistic version and refuses a stale version (409 VERSION_CONFLICT)', async () => {
      const plan = await createPlan(owner.accessToken, { name: 'Plano versao' });
      const updated = await request(app.http)
        .patch(`/v1/service-plans/${plan.id}`)
        .set(auth(owner.accessToken))
        .send({ version: plan.version, priceCents: 45_000, description: null })
        .expect(200);
      expect(updated.body).toMatchObject({ priceCents: 45_000, version: 2 });
      const stale = await request(app.http)
        .patch(`/v1/service-plans/${plan.id}`)
        .set(auth(owner.accessToken))
        .send({ version: plan.version, priceCents: 1 })
        .expect(409);
      expect(stale.body.code).toBe('VERSION_CONFLICT');
      const rename = await request(app.http)
        .patch(`/v1/service-plans/${plan.id}`)
        .set(auth(owner.accessToken))
        .send({ version: 2, name: 'Consultoria mensal' })
        .expect(409);
      expect(rename.body.code).toBe('CONFLICT');
    });

    it('deletes an unused plan (204) and then answers 404', async () => {
      const plan = await createPlan(owner.accessToken, { name: 'Plano descartado' });
      await request(app.http)
        .delete(`/v1/service-plans/${plan.id}`)
        .set(auth(owner.accessToken))
        .expect(204);
      await request(app.http)
        .get(`/v1/service-plans/${plan.id}`)
        .set(auth(owner.accessToken))
        .expect(404);
      await request(app.http)
        .delete(`/v1/service-plans/${plan.id}`)
        .set(auth(owner.accessToken))
        .expect(404);
    });

    it('writes an audit row for each write', async () => {
      const plan = await createPlan(owner.accessToken, { name: 'Plano auditado' });
      await request(app.http)
        .patch(`/v1/service-plans/${plan.id}`)
        .set(auth(owner.accessToken))
        .send({ version: 1, active: false })
        .expect(200);
      await request(app.http)
        .delete(`/v1/service-plans/${plan.id}`)
        .set(auth(owner.accessToken))
        .expect(204);
      const rows = await db.owner.auditLog.findMany({
        where: { tenantId: owner.tenantId, targetId: plan.id },
        orderBy: { createdAt: 'asc' },
      });
      expect(rows.map((row) => [row.action, row.reason, row.actorId])).toEqual([
        ['service-plan.create', null, owner.userId],
        ['service-plan.update', 'active:false', owner.userId],
        ['service-plan.delete', null, owner.userId],
      ]);
    });
  });

  describe('client plans (RN45 to RN47)', () => {
    it('gives a plan with copies of the price and the period, and a new price does not change them', async () => {
      const plan = await createPlan(owner.accessToken, { name: 'Copia de preco' });
      const client = await insertClient(db, owner.tenantId, owner.userId, { name: 'Ana' });
      expect(await historyOf(owner.accessToken, client.id)).toEqual({ current: null, history: [] });

      const assigned = (await assign(owner.accessToken, client.id, { planId: plan.id }))
        .body as HistoryBody;
      expect(assigned.current).toMatchObject({
        planId: plan.id,
        planName: 'Copia de preco',
        priceCents: 30_000,
        period: 'MONTHLY',
        startsOn: today(),
        endsOn: null,
        assignedById: owner.userId,
      });
      expect((await getPlan(owner.accessToken, plan.id)).activeClients).toBe(1);

      await request(app.http)
        .patch(`/v1/service-plans/${plan.id}`)
        .set(auth(owner.accessToken))
        .send({ version: plan.version, priceCents: 99_000, period: 'YEARLY' })
        .expect(200);
      const after = await historyOf(owner.accessToken, client.id);
      expect(after.current).toMatchObject({ priceCents: 30_000, period: 'MONTHLY' });
    });

    it('keeps the history: a change ends the current plan on the new start', async () => {
      const first = await createPlan(owner.accessToken, { name: 'Historico A' });
      const second = await createPlan(owner.accessToken, {
        name: 'Historico B',
        priceCents: 50_000,
        period: 'QUARTERLY',
      });
      const client = await insertClient(db, owner.tenantId, owner.userId, { name: 'Bruno' });
      await assign(owner.accessToken, client.id, { planId: first.id, startsOn: '2026-08-01' });
      const changed = (
        await assign(owner.accessToken, client.id, { planId: second.id, startsOn: '2026-09-15' })
      ).body as HistoryBody;
      expect(changed.current).toMatchObject({
        planId: second.id,
        priceCents: 50_000,
        period: 'QUARTERLY',
        startsOn: '2026-09-15',
      });
      expect(changed.history).toEqual([
        expect.objectContaining({ planId: first.id, startsOn: '2026-08-01', endsOn: '2026-09-15' }),
      ]);
      expect((await getPlan(owner.accessToken, first.id)).activeClients).toBe(0);
      expect((await getPlan(owner.accessToken, second.id)).activeClients).toBe(1);

      const early = await assign(
        owner.accessToken,
        client.id,
        { planId: first.id, startsOn: '2026-09-14' },
        400,
      );
      expect(early.body.code).toBe('VALIDATION_FAILED');
      expect(early.body.errors).toEqual([expect.objectContaining({ path: 'startsOn' })]);

      const audit = await db.owner.auditLog.findMany({
        where: { tenantId: owner.tenantId, targetId: client.id },
        orderBy: { createdAt: 'asc' },
      });
      expect(audit.map((row) => row.action)).toEqual([
        'client.service-plan.assign',
        'client.service-plan.assign',
      ]);
    });

    it('changes nothing when the same plan with the same price is given again', async () => {
      const plan = await createPlan(owner.accessToken, { name: 'Mesmo plano' });
      const client = await insertClient(db, owner.tenantId, owner.userId, { name: 'Carla' });
      const first = (await assign(owner.accessToken, client.id, { planId: plan.id }))
        .body as HistoryBody;
      const again = (await assign(owner.accessToken, client.id, { planId: plan.id }))
        .body as HistoryBody;
      expect(again).toEqual(first);
      expect(await db.owner.clientServicePlan.count({ where: { clientId: client.id } })).toBe(1);
    });

    it('refuses an inactive plan (409 SERVICE_PLAN_INACTIVE)', async () => {
      const plan = await createPlan(owner.accessToken, { name: 'Plano inativo' });
      await request(app.http)
        .patch(`/v1/service-plans/${plan.id}`)
        .set(auth(owner.accessToken))
        .send({ version: plan.version, active: false })
        .expect(200);
      const client = await insertClient(db, owner.tenantId, owner.userId);
      const refused = await assign(owner.accessToken, client.id, { planId: plan.id }, 409);
      expect(refused.body.code).toBe('SERVICE_PLAN_INACTIVE');
      expect(await db.owner.clientServicePlan.count({ where: { clientId: client.id } })).toBe(0);
    });

    it('refuses to delete a plan that a client uses or used (409 SERVICE_PLAN_IN_USE)', async () => {
      const plan = await createPlan(owner.accessToken, { name: 'Plano em uso' });
      const client = await insertClient(db, owner.tenantId, owner.userId);
      await assign(owner.accessToken, client.id, { planId: plan.id });
      const inUse = await request(app.http)
        .delete(`/v1/service-plans/${plan.id}`)
        .set(auth(owner.accessToken))
        .expect(409);
      expect(inUse.body.code).toBe('SERVICE_PLAN_IN_USE');

      // An ended period also keeps the plan.
      await request(app.http)
        .delete(`/v1/clients/${client.id}/service-plan`)
        .set(auth(owner.accessToken))
        .expect(200);
      const used = await request(app.http)
        .delete(`/v1/service-plans/${plan.id}`)
        .set(auth(owner.accessToken))
        .expect(409);
      expect(used.body.code).toBe('SERVICE_PLAN_IN_USE');
    });

    /** Runs `body` with "today" = `day` in America/Sao_Paulo (15:00 UTC is 12:00 in Sao Paulo). */
    async function onDay<T>(day: string, body: () => Promise<T>): Promise<T> {
      clock.offsetMs = Date.parse(`${day}T15:00:00.000Z`) - Date.now();
      try {
        return await body();
      } finally {
        clock.offsetMs = 0;
      }
    }

    it('refuses a start after today and changes nothing (P2-A1, review scenario)', async () => {
      const a = await createPlan(owner.accessToken, { name: 'Futuro A' });
      const b = await createPlan(owner.accessToken, { name: 'Futuro B', priceCents: 45_000 });
      const client = await insertClient(db, owner.tenantId, owner.userId);
      await onDay('2026-10-18', async () => {
        await assign(owner.accessToken, client.id, { planId: a.id, startsOn: '2026-10-01' });
        const before = await historyOf(owner.accessToken, client.id);

        const future = await assign(
          owner.accessToken,
          client.id,
          { planId: b.id, startsOn: '2026-11-01' },
          400,
        );
        expect(future.body.code).toBe('VALIDATION_FAILED');
        expect(future.body.errors).toEqual([
          expect.objectContaining({
            path: 'startsOn',
            message: expect.stringContaining('2026-10-18'),
          }),
        ]);
        expect(await historyOf(owner.accessToken, client.id)).toEqual(before);
        expect(before.current).toMatchObject({
          planId: a.id,
          startsOn: '2026-10-01',
          endsOn: null,
        });
        const rows = await db.owner.clientServicePlan.findMany({ where: { clientId: client.id } });
        expect(rows.map((row) => [row.planId, row.endsOn])).toEqual([[a.id, null]]);

        // Tomorrow is also in the future; today is accepted.
        await assign(owner.accessToken, client.id, { planId: b.id, startsOn: '2026-10-19' }, 400);
        const changed = (
          await assign(owner.accessToken, client.id, { planId: b.id, startsOn: '2026-10-18' })
        ).body as HistoryBody;
        expect(changed.current).toMatchObject({ planId: b.id, startsOn: '2026-10-18' });
      });
    });

    it('refuses a new date for the same plan with the same price and period (P2-A6)', async () => {
      const plan = await createPlan(owner.accessToken, { name: 'Mesma data' });
      const client = await insertClient(db, owner.tenantId, owner.userId);
      await onDay('2026-10-18', async () => {
        const first = (
          await assign(owner.accessToken, client.id, { planId: plan.id, startsOn: '2026-10-01' })
        ).body as HistoryBody;
        const moved = await assign(
          owner.accessToken,
          client.id,
          { planId: plan.id, startsOn: '2026-10-10' },
          400,
        );
        expect(moved.body.code).toBe('VALIDATION_FAILED');
        expect(moved.body.errors).toEqual([expect.objectContaining({ path: 'startsOn' })]);
        expect(await historyOf(owner.accessToken, client.id)).toEqual(first);
        // The same date (or no date) is still the idempotent replay.
        const replay = (
          await assign(owner.accessToken, client.id, { planId: plan.id, startsOn: '2026-10-01' })
        ).body as HistoryBody;
        expect(replay).toEqual(first);
      });
    });

    it('ends the current plan today, and a second end answers 404', async () => {
      const plan = await createPlan(owner.accessToken, { name: 'Plano encerrado' });
      const client = await insertClient(db, owner.tenantId, owner.userId);
      await assign(owner.accessToken, client.id, { planId: plan.id, startsOn: '2026-01-10' });
      const ended = await request(app.http)
        .delete(`/v1/clients/${client.id}/service-plan`)
        .set(auth(owner.accessToken))
        .expect(200);
      expect(ended.body.current).toBeNull();
      expect(ended.body.history).toEqual([
        expect.objectContaining({ startsOn: '2026-01-10', endsOn: today() }),
      ]);
      const again = await request(app.http)
        .delete(`/v1/clients/${client.id}/service-plan`)
        .set(auth(owner.accessToken))
        .expect(404);
      expect(again.body.code).toBe('NOT_FOUND');
    });

    /**
     * A second connection plays the parallel request: it holds its change open until the API request waits
     * for its lock, and then it commits. So the race is the same in each run.
     */
    async function raceWith(
      parallelChange: (sql: PoolClient) => Promise<void>,
      clientId: string,
      planId: string,
    ): Promise<request.Response> {
      const sql = await db.ownerPool.connect();
      try {
        await sql.query('BEGIN');
        await parallelChange(sql);
        const pending = request(app.http)
          .put(`/v1/clients/${clientId}/service-plan`)
          .set(auth(owner.accessToken))
          .send({ planId })
          .then((response) => response);
        await waitForLockWait();
        await sql.query('COMMIT');
        return await pending;
      } finally {
        sql.release();
      }
    }

    /** Waits until a request waits for a lock. `done` stops the wait when the request ends first. */
    async function waitForLockWait(done: () => boolean = () => false): Promise<void> {
      for (let attempt = 0; attempt < 250; attempt += 1) {
        if (done()) return;
        const { rows } = await db.ownerPool.query<{ n: number }>(
          `SELECT count(*)::int AS n FROM pg_stat_activity
            WHERE datname = current_database() AND wait_event_type = 'Lock'`,
        );
        if ((rows[0]?.n ?? 0) > 0) return;
        await sleep(20);
      }
      throw new Error('The API request did not wait for the lock of the parallel change');
    }

    const insertCurrent = (clientId: string, planId: string) => async (sql: PoolClient) => {
      await sql.query(
        `INSERT INTO client_service_plans
           ("id", "tenantId", "clientId", "planId", "priceCents", "period", "startsOn")
         VALUES (gen_random_uuid(), $1, $2, $3, 1000, 'MONTHLY', $4::date)`,
        [owner.tenantId, clientId, planId, today()],
      );
    };

    it('refuses the loser of two parallel first assignments (unique index, 409 CONFLICT)', async () => {
      const a = await createPlan(owner.accessToken, { name: 'Paralelo A' });
      const b = await createPlan(owner.accessToken, { name: 'Paralelo B' });
      const client = await insertClient(db, owner.tenantId, owner.userId);
      const response = await raceWith(insertCurrent(client.id, a.id), client.id, b.id);
      expect(response.status).toBe(409);
      expect(response.body.code).toBe('CONFLICT');
      const rows = await db.owner.clientServicePlan.findMany({ where: { clientId: client.id } });
      expect(rows.map((row) => [row.planId, row.endsOn])).toEqual([[a.id, null]]);
    });

    it('refuses the loser of two parallel plan changes (stale current plan, 409 CONFLICT)', async () => {
      const a = await createPlan(owner.accessToken, { name: 'Troca A' });
      const b = await createPlan(owner.accessToken, { name: 'Troca B' });
      const c = await createPlan(owner.accessToken, { name: 'Troca C' });
      const client = await insertClient(db, owner.tenantId, owner.userId);
      await assign(owner.accessToken, client.id, { planId: a.id, startsOn: '2026-01-01' });
      const response = await raceWith(
        async (sql) => {
          await sql.query(
            `UPDATE client_service_plans SET "endsOn" = $2::date
              WHERE "clientId" = $1 AND "endsOn" IS NULL`,
            [client.id, today()],
          );
          await insertCurrent(client.id, b.id)(sql);
        },
        client.id,
        c.id,
      );
      expect(response.status).toBe(409);
      expect(response.body.code).toBe('CONFLICT');
      const current = await db.owner.clientServicePlan.findMany({
        where: { clientId: client.id, endsOn: null },
      });
      expect(current.map((row) => row.planId)).toEqual([b.id]);
    });

    it('refuses a plan that a parallel request deactivates (P2-A7, RN46, 409 SERVICE_PLAN_INACTIVE)', async () => {
      const plan = await createPlan(owner.accessToken, { name: 'Desativado em paralelo' });
      const client = await insertClient(db, owner.tenantId, owner.userId);
      const sql = await db.ownerPool.connect();
      let response: request.Response;
      try {
        await sql.query('BEGIN');
        await sql.query(
          `UPDATE service_plans SET "active" = false, "version" = "version" + 1 WHERE "id" = $1`,
          [plan.id],
        );
        let settled = false;
        const pending = request(app.http)
          .put(`/v1/clients/${client.id}/service-plan`)
          .set(auth(owner.accessToken))
          .send({ planId: plan.id })
          .then((result) => {
            settled = true;
            return result;
          });
        // With the share lock the API request waits for the deactivation. Without it, it ends first.
        await waitForLockWait(() => settled);
        await sql.query('COMMIT');
        response = await pending;
      } finally {
        sql.release();
      }
      expect(response.status).toBe(409);
      expect(response.body.code).toBe('SERVICE_PLAN_INACTIVE');
      expect(await db.owner.clientServicePlan.count({ where: { clientId: client.id } })).toBe(0);
    });

    it('keeps one current plan under a burst of parallel assignments', async () => {
      const plans = await Promise.all(
        [1, 2, 3, 4].map((n) => createPlan(owner.accessToken, { name: `Rajada ${String(n)}` })),
      );
      const client = await insertClient(db, owner.tenantId, owner.userId);
      const responses = await Promise.all(
        plans.map((plan) =>
          request(app.http)
            .put(`/v1/clients/${client.id}/service-plan`)
            .set(auth(owner.accessToken))
            .send({ planId: plan.id }),
        ),
      );
      for (const response of responses) {
        expect([200, 409]).toContain(response.status);
        if (response.status === 409) expect(response.body.code).toBe('CONFLICT');
      }
      expect(responses.some((response) => response.status === 200)).toBe(true);
      const current = await db.owner.clientServicePlan.count({
        where: { clientId: client.id, endsOn: null },
      });
      expect(current).toBe(1);
    });

    it('does not count a soft-deleted client in `activeClients`', async () => {
      const plan = await createPlan(owner.accessToken, { name: 'Contagem' });
      const kept = await insertClient(db, owner.tenantId, owner.userId);
      const removed = await insertClient(db, owner.tenantId, owner.userId);
      await assign(owner.accessToken, kept.id, { planId: plan.id });
      await assign(owner.accessToken, removed.id, { planId: plan.id });
      expect((await getPlan(owner.accessToken, plan.id)).activeClients).toBe(2);
      await request(app.http)
        .delete(`/v1/clients/${removed.id}`)
        .set(auth(owner.accessToken))
        .expect(204);
      expect((await getPlan(owner.accessToken, plan.id)).activeClients).toBe(1);
      await historyOf(owner.accessToken, removed.id, 404);
    });
  });

  describe('ownership and tenant isolation', () => {
    it('a TRAINER with `:own` scope reaches only the plans of the own clients', async () => {
      const plan = await createPlan(owner.accessToken, { name: 'Plano do dono' });
      const ownersClient = await insertClient(db, owner.tenantId, owner.userId);
      const colleagueClient = await insertClient(db, owner.tenantId, colleague.userId);
      await assign(owner.accessToken, ownersClient.id, { planId: plan.id });

      // The plans belong to the tenant: the colleague reads them.
      await request(app.http)
        .get(`/v1/service-plans/${plan.id}`)
        .set(auth(colleague.token))
        .expect(200);

      for (const call of [
        () => request(app.http).get(`/v1/clients/${ownersClient.id}/service-plan`),
        () =>
          request(app.http)
            .put(`/v1/clients/${ownersClient.id}/service-plan`)
            .send({ planId: plan.id }),
        () => request(app.http).delete(`/v1/clients/${ownersClient.id}/service-plan`),
      ]) {
        const response = await call().set(auth(colleague.token)).expect(403);
        expect(response.body.code).toBe('FORBIDDEN');
      }
      expect(
        await db.owner.clientServicePlan.count({
          where: { clientId: ownersClient.id, endsOn: null },
        }),
      ).toBe(1);

      const own = (await assign(colleague.token, colleagueClient.id, { planId: plan.id }))
        .body as HistoryBody;
      expect(own.current?.assignedById).toBe(colleague.userId);
      // The owner of the tenant reaches the client of the colleague (`client:read:tenant`).
      expect((await historyOf(owner.accessToken, colleagueClient.id)).current?.planId).toBe(
        plan.id,
      );
    });

    it('another tenant sees none of the plans and none of the client plans', async () => {
      const plan = await createPlan(owner.accessToken, { name: 'Plano isolado' });
      const client = await insertClient(db, owner.tenantId, owner.userId);
      await assign(owner.accessToken, client.id, { planId: plan.id });
      const foreignClient = await insertClient(db, otherTenant.tenantId, otherTenant.userId);

      const list = await request(app.http)
        .get('/v1/service-plans')
        .query({ includeInactive: 'true', limit: 100 })
        .set(auth(otherTenant.accessToken))
        .expect(200);
      expect((list.body.items as PlanBody[]).some((p) => p.id === plan.id)).toBe(false);
      await request(app.http)
        .get(`/v1/service-plans/${plan.id}`)
        .set(auth(otherTenant.accessToken))
        .expect(404);
      await request(app.http)
        .patch(`/v1/service-plans/${plan.id}`)
        .set(auth(otherTenant.accessToken))
        .send({ version: 1, name: 'Invadido' })
        .expect(404);
      await request(app.http)
        .delete(`/v1/service-plans/${plan.id}`)
        .set(auth(otherTenant.accessToken))
        .expect(404);
      await historyOf(otherTenant.accessToken, client.id, 404);
      await request(app.http)
        .delete(`/v1/clients/${client.id}/service-plan`)
        .set(auth(otherTenant.accessToken))
        .expect(404);
      // A plan of tenant A cannot go to a client of tenant B.
      await assign(otherTenant.accessToken, foreignClient.id, { planId: plan.id }, 404);
      expect(
        await db.owner.clientServicePlan.count({ where: { clientId: foreignClient.id } }),
      ).toBe(0);
      expect((await getPlan(owner.accessToken, plan.id)).name).toBe('Plano isolado');
    });
  });

  describe('LGPD (section 9)', () => {
    it('exports the plan history and the anonymization keeps the rows', async () => {
      const plan = await createPlan(owner.accessToken, { name: 'Plano LGPD' });
      const later = await createPlan(owner.accessToken, { name: 'Plano LGPD 2' });
      const client = await insertClient(db, owner.tenantId, owner.userId, { name: 'Diana' });
      await assign(owner.accessToken, client.id, { planId: plan.id, startsOn: '2026-02-01' });
      await assign(owner.accessToken, client.id, { planId: later.id, startsOn: '2026-03-01' });

      const exported = await request(app.http)
        .get(`/v1/clients/${client.id}/export`)
        .set(auth(owner.accessToken))
        .expect(200);
      expect(
        (exported.body.servicePlans as PeriodBody[]).map((p) => [p.planName, p.startsOn, p.endsOn]),
      ).toEqual([
        ['Plano LGPD', '2026-02-01', '2026-03-01'],
        ['Plano LGPD 2', '2026-03-01', null],
      ]);

      await request(app.http)
        .delete(`/v1/clients/${client.id}`)
        .set(auth(owner.accessToken))
        .expect(204);
      const { ClientsService } = await import('../../src/clients/clients.service.js');
      expect(await app.app.get(ClientsService).anonymizeClient(owner.tenantId, client.id)).toBe(
        true,
      );
      expect(await db.owner.clientServicePlan.count({ where: { clientId: client.id } })).toBe(2);
    });
  });
});
