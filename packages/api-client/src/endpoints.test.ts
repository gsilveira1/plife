import { describe, expect, it, vi } from 'vitest';
import {
  ClientPage,
  ExerciseMedia,
  ExerciseMediaListResponse,
  LinkSheetResponse,
  NoticeCountDto,
  NoticeListDto,
  WhatsappConnectionDto,
  Sheet,
  TenantStorageUsage,
  TokenResponse,
  TrainingSession,
} from '@personallife/contracts';
import type { z } from 'zod';
import { createApi, ENDPOINT_CATALOGUE } from './endpoints.js';
import type { HttpClient } from './http.js';

/** Every route of section 7.4 of the architecture. */
const SECTION_7_4 = [
  'POST /v1/auth/login',
  'POST /v1/auth/refresh',
  'POST /v1/auth/logout',
  'POST /v1/auth/mfa/verify',
  'POST /v1/clients',
  'GET /v1/clients',
  'PUT /v1/clients/:id/pin',
  'GET /v1/anamnesis-templates',
  'POST /v1/clients/:id/anamneses',
  'GET /v1/clients/:id/anamneses',
  'POST /v1/clients/:id/sheets',
  'GET /v1/clients/:id/sheets',
  'PUT /v1/sheets/:id',
  'POST /v1/sheets/:id/activate',
  'POST /v1/sheets/:id/duplicate',
  'POST /v1/clients/:id/link',
  'DELETE /v1/links/:id',
  'PUT /v1/clients/:id/modality',
  'PUT /v1/clients/:id/entitlements',
  'POST /v1/clients/:id/assessments/skinfold',
  'POST /v1/clients/:id/assessments/posture',
  'GET /v1/clients/:id/assessments',
  'POST /v1/assessments/skinfold/preview',
  'POST /v1/clients/:id/sessions',
  'GET /v1/clients/:id/progress',
  'POST /v1/link/unlock',
  'POST /v1/link/consent',
  'GET /v1/link/sheet',
  'POST /v1/link/sessions',
  'POST /v1/link/sessions/:id/sets',
  'PATCH /v1/link/sessions/:id',
  'GET /v1/link/history',
  'GET /v1/link/assessments',
  'GET /v1/link/anamnesis',
  'POST /v1/link/anamnesis',
  'GET /v1/link/manifest.webmanifest',
  'GET /v1/admin/tenants',
  'POST /v1/admin/tenants/:id/access',
  'PUT /v1/admin/exercise-library/:id',
  'GET /v1/admin/audit',
];

function fakeHttp() {
  const request = vi.fn(async () => undefined as unknown);
  const http: HttpClient = { request: request as unknown as HttpClient['request'] };
  return { http, request };
}

describe('ENDPOINT_CATALOGUE', () => {
  it('contains every route of section 7.4', () => {
    const keys = ENDPOINT_CATALOGUE.map((e) => `${e.method} ${e.path}`);
    for (const route of SECTION_7_4) {
      expect(keys).toContain(route);
    }
  });

  it('has no duplicate route', () => {
    const keys = ENDPOINT_CATALOGUE.map((e) => `${e.method} ${e.path}`);
    expect(new Set(keys).size).toBe(keys.length);
  });

  it('names the group of each route', () => {
    for (const e of ENDPOINT_CATALOGUE) {
      expect(e.group.length).toBeGreaterThan(0);
      expect(e.path.startsWith('/v1/')).toBe(true);
    }
  });
});

describe('createApi', () => {
  it('exposes the fifteen groups (patch 2: platform, servicePlans; whatsapp; notices)', () => {
    const { http } = fakeHttp();
    const api = createApi(http);
    expect(Object.keys(api).sort()).toEqual(
      [
        'admin',
        'anamnesis',
        'assessments',
        'auth',
        'clients',
        'exerciseMedia',
        'exercises',
        'link',
        'links',
        'notices',
        'platform',
        'servicePlans',
        'sheets',
        'trainingLogs',
        'whatsapp',
      ].sort(),
    );
  });

  it('patch 2: servicePlans.update sends a PATCH and the admin job routes fill the queue and the id', async () => {
    const { http, request } = fakeHttp();
    const api = createApi(http);
    await api.servicePlans.update('p1', { version: 1, active: false });
    await api.admin.retryJob('auth.mail', 'j1', { reason: 'retry after the SMTP fix' });
    expect(
      request.mock.calls.map((call: unknown[]) => `${String(call[0])} ${String(call[1])}`),
    ).toEqual(['PATCH /v1/service-plans/p1', 'POST /v1/admin/jobs/auth.mail/j1/retry']);
  });

  it('notices plan, step 2: the notice routes of the caller', async () => {
    const { http, request } = fakeHttp();
    const api = createApi(http);
    await api.notices.count();
    await api.notices.list({ tab: 'all', cursor: 'c1' });
    await api.notices.markRead('n1');
    await api.notices.markAllRead();
    expect(request.mock.calls).toEqual([
      ['GET', '/v1/notices/count', { schema: NoticeCountDto }],
      ['GET', '/v1/notices', { query: { tab: 'all', cursor: 'c1' }, schema: NoticeListDto }],
      ['POST', '/v1/notices/n1/read', {}],
      ['POST', '/v1/notices/read-all', {}],
    ]);
    expect(ENDPOINT_CATALOGUE.filter((e) => e.group === 'notices')).toHaveLength(4);
  });

  it('whatsapp.connection reads the live connection and validates the response', async () => {
    const { http, request } = fakeHttp();
    await createApi(http).whatsapp.connection();
    expect(request).toHaveBeenCalledWith('GET', '/v1/whatsapp/instance/connection', {
      schema: WhatsappConnectionDto,
    });
    const routes = ENDPOINT_CATALOGUE.map((e) => `${e.method} ${e.path}`);
    expect(routes).toContain('GET /v1/whatsapp/instance/connection');
    expect(routes).not.toContain('PUT /v1/whatsapp/bot');
  });

  it('auth.login posts the credentials and validates with LoginResponse', async () => {
    const { http, request } = fakeHttp();
    await createApi(http).auth.login({ email: 'a@b.c', password: 'secret-password' });
    expect(request).toHaveBeenCalledWith('POST', '/v1/auth/login', {
      body: { email: 'a@b.c', password: 'secret-password' },
      schema: expect.anything(),
    });
  });

  it('auth.refresh and auth.logout need no body', async () => {
    const { http, request } = fakeHttp();
    const api = createApi(http);
    await api.auth.refresh();
    await api.auth.logout();
    expect(request).toHaveBeenNthCalledWith(1, 'POST', '/v1/auth/refresh', {
      schema: TokenResponse,
    });
    expect(request).toHaveBeenNthCalledWith(2, 'POST', '/v1/auth/logout', {});
  });

  it('clients.list passes the query and the page schema', async () => {
    const { http, request } = fakeHttp();
    await createApi(http).clients.list({ q: 'ana', limit: 10 });
    expect(request).toHaveBeenCalledWith('GET', '/v1/clients', {
      query: { q: 'ana', limit: 10 },
      schema: ClientPage,
    });
  });

  it('patch 1: the exercise media routes fill the exercise id and the media id', async () => {
    const { http, request } = fakeHttp();
    const api = createApi(http);
    await api.exerciseMedia.complete('e1', 'm1');
    await api.exerciseMedia.remove('e1', 'm1');
    await api.admin.libraryMediaList('e2');
    await api.exerciseMedia.storage();
    expect(request).toHaveBeenNthCalledWith(1, 'POST', '/v1/exercises/e1/media/m1/complete', {
      schema: ExerciseMedia,
    });
    expect(request).toHaveBeenNthCalledWith(2, 'DELETE', '/v1/exercises/e1/media/m1', {});
    expect(request).toHaveBeenNthCalledWith(3, 'GET', '/v1/admin/exercise-library/e2/media', {
      schema: ExerciseMediaListResponse,
    });
    expect(request).toHaveBeenNthCalledWith(4, 'GET', '/v1/tenant/storage', {
      schema: TenantStorageUsage,
    });
  });

  it('fills the path parameters and encodes them', async () => {
    const { http, request } = fakeHttp();
    const api = createApi(http);
    await api.clients.setPin('c 1', { pin: '123456' });
    await api.sheets.activate('s1');
    await api.sheets.duplicate('s1', { clientId: '11111111-1111-4111-8111-111111111111' });
    await api.links.revoke('l1');
    expect(request).toHaveBeenNthCalledWith(1, 'PUT', '/v1/clients/c%201/pin', {
      body: { pin: '123456' },
    });
    expect(request).toHaveBeenNthCalledWith(2, 'POST', '/v1/sheets/s1/activate', { schema: Sheet });
    expect(request).toHaveBeenNthCalledWith(3, 'POST', '/v1/sheets/s1/duplicate', {
      query: { clientId: '11111111-1111-4111-8111-111111111111' },
      schema: Sheet,
    });
    expect(request).toHaveBeenNthCalledWith(4, 'DELETE', '/v1/links/l1', {});
  });

  it('link.startSession and link.appendSets send the Idempotency-Key', async () => {
    const { http, request } = fakeHttp();
    const api = createApi(http);
    const body = { id: 'x', sheetId: 's', workoutId: 'w', startedAt: '2026-10-17T10:00:00Z' };
    await api.link.startSession(body, 'idem-key-1');
    await api.link.appendSets('x', { sets: [] }, 'idem-key-2');
    await api.trainingLogs.create('c1', body, 'idem-key-3');
    expect(request).toHaveBeenNthCalledWith(1, 'POST', '/v1/link/sessions', {
      body,
      idempotencyKey: 'idem-key-1',
      schema: TrainingSession,
    });
    expect(request).toHaveBeenNthCalledWith(2, 'POST', '/v1/link/sessions/x/sets', {
      body: { sets: [] },
      idempotencyKey: 'idem-key-2',
      schema: TrainingSession,
    });
    expect(request).toHaveBeenNthCalledWith(3, 'POST', '/v1/clients/c1/sessions', {
      body,
      idempotencyKey: 'idem-key-3',
      schema: TrainingSession,
    });
  });

  it('link.sheet reads the active sheet', async () => {
    const { http, request } = fakeHttp();
    await createApi(http).link.sheet();
    expect(request).toHaveBeenCalledWith('GET', '/v1/link/sheet', { schema: LinkSheetResponse });
  });

  it('admin.users, createUser, and updateTenantPlan parse the answers of the API (no field dropped)', async () => {
    const { http, request } = fakeHttp();
    const api = createApi(http);
    const now = '2026-10-18T12:00:00.000Z';
    const user = {
      id: '6f1c2e3a-5b7d-4c8e-9f0a-1b2c3d4e5f01',
      email: 'admin@example.com',
      name: 'Admin',
      mfaEnabled: true,
      roleKeys: ['PLATFORM_ADMIN'],
      tenantId: null,
      createdAt: now,
      memberships: [
        { id: '6f1c2e3a-5b7d-4c8e-9f0a-1b2c3d4e5f02', roleKey: 'PLATFORM_ADMIN', createdAt: now },
      ],
    };
    const tenant = {
      id: '6f1c2e3a-5b7d-4c8e-9f0a-1b2c3d4e5f03',
      name: 'Studio',
      plan: 'PRO',
      activeClients: 3,
      memberCount: 1,
      createdAt: now,
      updatedAt: now,
      members: [],
    };
    const schemaOf = () =>
      (request.mock.calls.at(-1) as unknown as [string, string, { schema: z.ZodType }])[2].schema;

    await api.admin.users();
    expect(schemaOf().parse({ items: [user], nextCursor: null })).toEqual({
      items: [user],
      nextCursor: null,
    });
    await api.admin.createUser({
      name: 'Admin',
      email: 'admin@example.com',
      password: 'SenhaForte123!',
      roleKey: 'PLATFORM_ADMIN',
    });
    expect(schemaOf().parse(user)).toEqual(user);
    await api.admin.updateTenantPlan(tenant.id, { plan: 'PRO', reason: 'support ticket 42' });
    expect(schemaOf().parse(tenant)).toEqual(tenant);
  });

  it('admin.tenantAccess posts the reason', async () => {
    const { http, request } = fakeHttp();
    await createApi(http).admin.tenantAccess('t1', { reason: 'support ticket 42' });
    expect(request).toHaveBeenCalledWith('POST', '/v1/admin/tenants/t1/access', {
      body: { reason: 'support ticket 42' },
      schema: expect.anything(),
    });
  });

  it('every function of every group calls request with a catalogued route', async () => {
    const { http, request } = fakeHttp();
    const api = createApi(http);
    // Every path parameter becomes `:id`, so a route with two parameters (patch 1) also matches.
    const catalogued = new Set(
      ENDPOINT_CATALOGUE.map((e) => `${e.method} ${e.path.replace(/:\w+/g, ':id')}`),
    );
    let count = 0;
    for (const group of Object.values(api)) {
      for (const fn of Object.values(
        group as Record<string, (...args: unknown[]) => Promise<unknown>>,
      )) {
        request.mockClear();
        // The second argument is a body, a query, or a second path parameter (the fake ignores bodies).
        await fn('p1', 'p1', 'idem');
        count += 1;
        const [method, path] = request.mock.calls[0] as unknown as [string, string];
        const template = path.replace(/\/p1(?=\/|$)/g, '/:id');
        expect(catalogued.has(`${method} ${template}`), `${method} ${path}`).toBe(true);
      }
    }
    expect(count).toBe(ENDPOINT_CATALOGUE.length);
  });
});
