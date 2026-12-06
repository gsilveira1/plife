import { randomUUID } from 'node:crypto';
import { RequestMethod } from '@nestjs/common';
import { METHOD_METADATA, PATH_METADATA } from '@nestjs/common/constants';
import { MetadataScanner, ModulesContainer, Reflector } from '@nestjs/core';
import { SYSTEM_ROLES, hasPermission } from '@personallife/authz';
import type { SystemRoleKey } from '@personallife/authz';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { LINK_SCOPE_KEY, PERMISSION_KEY } from '../../src/authz/decorators';
import { AUTHENTICATED_KEY } from '../../src/common/decorators/authenticated.decorator';
import { PUBLIC_KEY } from '../../src/common/decorators/public.decorator';
import { createTestApp, createTestDatabase, registerTrainer } from './harness';
import type { TestApp, TestDatabase } from './harness';

interface RouteInfo {
  method: string;
  path: string;
  permission?: string;
  linkScope?: string;
  isPublic: boolean;
  authenticated: boolean;
  handlerName: string;
}

function join(prefix: string | string[] | undefined, path: string | string[] | undefined): string {
  const first = Array.isArray(prefix) ? prefix[0] : prefix;
  const second = Array.isArray(path) ? path[0] : path;
  const combined = `/${[first, second].filter((part) => part && part !== '/').join('/')}`;
  return combined.replace(/\/+/g, '/');
}

/** Lists every registered route with its access decorators, through the Nest discovery service. */
function listRoutes(app: TestApp['app']): RouteInfo[] {
  const modules = app.get(ModulesContainer);
  const scanner = new MetadataScanner();
  const reflector = new Reflector();
  const routes: RouteInfo[] = [];
  const wrappers = [...modules.values()].flatMap((module) => [...module.controllers.values()]);
  for (const wrapper of wrappers) {
    const { instance, metatype } = wrapper;
    if (!instance || !metatype) continue;
    const prefix = Reflect.getMetadata(PATH_METADATA, metatype) as string | string[] | undefined;
    const prototype = Object.getPrototypeOf(instance) as object;
    for (const name of scanner.getAllMethodNames(prototype)) {
      const handler = (prototype as Record<string, (...args: unknown[]) => unknown>)[name]!;
      const method = Reflect.getMetadata(METHOD_METADATA, handler) as RequestMethod | undefined;
      if (method === undefined) continue;
      const path = Reflect.getMetadata(PATH_METADATA, handler) as string | string[] | undefined;
      const targets = [handler, metatype];
      routes.push({
        method: RequestMethod[method]!,
        path: join(prefix, path),
        permission: reflector.getAllAndOverride<string | undefined>(PERMISSION_KEY, targets),
        linkScope: reflector.getAllAndOverride<string | undefined>(LINK_SCOPE_KEY, targets),
        isPublic: reflector.getAllAndOverride<boolean | undefined>(PUBLIC_KEY, targets) === true,
        authenticated:
          reflector.getAllAndOverride<object | undefined>(AUTHENTICATED_KEY, targets) !== undefined,
        handlerName: `${metatype.name}.${name}`,
      });
    }
  }
  return routes;
}

describe('authorization matrix (section 5.3)', () => {
  let db: TestDatabase;
  let app: TestApp;
  let routes: RouteInfo[];
  const tokens = new Map<SystemRoleKey, string>();

  beforeAll(async () => {
    db = await createTestDatabase();
    // Patch 2: `AppModule` wires `PlatformPlansModule` and `ServicePlansModule`, so the matrix proves the wiring.
    app = await createTestApp(db);
    routes = listRoutes(app.app);
    const trainer = await registerTrainer(app.http, 'matrix');
    const { TokenService } = await import('../../src/auth/token.service.js');
    const tokenService = app.app.get(TokenService);
    const admin = await db.owner.user.findFirstOrThrow({ where: { email: 'admin@test.local' } });
    for (const key of Object.keys(SYSTEM_ROLES) as SystemRoleKey[]) {
      const role = await db.owner.role.findFirstOrThrow({ where: { tenantId: null, key } });
      const platform = SYSTEM_ROLES[key].scope === 'PLATFORM';
      const signed = await tokenService.signAccessToken({
        sub: platform ? admin.id : trainer.userId,
        tenantId: platform ? null : trainer.tenantId,
        roleIds: [role.id],
      });
      tokens.set(key, signed.token);
    }
  });

  afterAll(async () => {
    await app.close();
    await db.drop();
  });

  it('every route carries exactly one access decorator', () => {
    expect(routes.length).toBeGreaterThanOrEqual(20);
    for (const route of routes) {
      const markers = [
        route.permission !== undefined,
        route.linkScope !== undefined,
        route.isPublic,
        route.authenticated,
      ].filter(Boolean).length;
      expect(
        markers,
        `${route.method} ${route.path} (${route.handlerName}) must have exactly one of @Public, @Authenticated, @RequirePermission, @RequireLinkScope`,
      ).toBe(1);
    }
  });

  /** Expected access decorator of each route of the patch 2 slices (one row for each route). */
  const EXPECTED_PERMISSIONS: [method: string, path: string, permission: string][] = [
    ['GET', '/v1/service-plans', 'service-plan:read'],
    ['POST', '/v1/service-plans', 'service-plan:write'],
    ['GET', '/v1/service-plans/:id', 'service-plan:read'],
    ['PATCH', '/v1/service-plans/:id', 'service-plan:write'],
    ['DELETE', '/v1/service-plans/:id', 'service-plan:write'],
    ['GET', '/v1/clients/:id/service-plan', 'service-plan:read'],
    ['PUT', '/v1/clients/:id/service-plan', 'service-plan:write'],
    ['DELETE', '/v1/clients/:id/service-plan', 'service-plan:write'],
  ];

  it.each(EXPECTED_PERMISSIONS)('%s %s needs %s', (method, path, permission) => {
    const route = routes.find((r) => r.method === method && r.path === path);
    expect(route, `${method} ${path} is not registered`).toBeDefined();
    expect(route?.permission).toBe(permission);
  });

  it('patch 2 (S8): the register, the preview, and the confirm routes are public', async () => {
    for (const path of [
      '/v1/auth/register',
      '/v1/auth/register/preview',
      '/v1/auth/register/confirm',
    ]) {
      const route = routes.find((r) => r.method === 'POST' && r.path === path);
      expect(route, `POST ${path}`).toMatchObject({ isPublic: true, authenticated: false });
      expect(route?.permission).toBeUndefined();
      // No token: the route answers with a validation error, not 401 or 403.
      const response = await request(app.http).post(path).send({});
      expect(response.status, `POST ${path}`).toBe(400);
    }
  });

  it('a route without a decorator is denied by the global guard (default deny)', async () => {
    const { Controller, Get, Module } = await import('@nestjs/common');
    const { Test } = await import('@nestjs/testing');
    const { AppModule } = await import('../../src/app.module.js');
    const { configureApp } = await import('../../src/bootstrap.js');

    @Controller('v1/unmarked')
    class UnmarkedController {
      @Get()
      get(): { ok: boolean } {
        return { ok: true };
      }
    }
    @Module({ controllers: [UnmarkedController] })
    class UnmarkedModule {}

    const moduleRef = await Test.createTestingModule({
      imports: [AppModule, UnmarkedModule],
    }).compile();
    const extra = moduleRef.createNestApplication({ bodyParser: false, logger: false });
    configureApp(extra as never);
    await extra.init();
    try {
      const denied = await request(extra.getHttpServer())
        .get('/v1/unmarked')
        .set('Authorization', `Bearer ${tokens.get('TENANT_OWNER')}`)
        .expect(403);
      expect(denied.body.code).toBe('FORBIDDEN');
      await request(extra.getHttpServer()).get('/v1/unmarked').expect(403);
    } finally {
      await extra.close();
    }
  });

  it('role x route: the guard allows only the roles that hold the permission', async () => {
    const permissionRoutes = routes.filter((route) => route.permission !== undefined);
    expect(permissionRoutes.length).toBeGreaterThanOrEqual(3);
    const results: string[] = [];
    for (const route of permissionRoutes) {
      const path = route.path.replace(/:id/g, randomUUID());
      for (const key of Object.keys(SYSTEM_ROLES) as SystemRoleKey[]) {
        const allowed = hasPermission(SYSTEM_ROLES[key].permissions, route.permission as never);
        const response = await request(app.http)
          [route.method.toLowerCase() as 'get' | 'post' | 'put' | 'delete' | 'patch'](path)
          .set('Authorization', `Bearer ${tokens.get(key)}`)
          .send({});
        const got403 = response.status === 403;
        results.push(`${key} ${route.method} ${route.path} -> ${response.status}`);
        expect(
          got403,
          `${key} on ${route.method} ${route.path} (${route.permission}) expected ${allowed ? 'access' : '403'}, got ${response.status}`,
        ).toBe(!allowed);
      }
      // Without a token the route is 401.
      await request(app.http)
        [route.method.toLowerCase() as 'get' | 'post' | 'put' | 'delete' | 'patch'](path)
        .send({})
        .expect(401);
    }
    expect(results.length).toBe(permissionRoutes.length * 4);
  });

  it('patch 2 (section 16.3): the jobs panel routes carry the jobs permissions of PLATFORM_ADMIN only', () => {
    const expected: Record<string, string> = {
      'GET /v1/admin/jobs/overview': 'platform:jobs:read',
      'GET /v1/admin/jobs': 'platform:jobs:read',
      'GET /v1/admin/jobs/:queue/:id': 'platform:jobs:read',
      'POST /v1/admin/jobs/run': 'platform:jobs:manage',
      'POST /v1/admin/jobs/:queue/:id/retry': 'platform:jobs:manage',
      'POST /v1/admin/jobs/:queue/:id/cancel': 'platform:jobs:manage',
    };
    const actual = Object.fromEntries(
      routes
        .filter((route) => route.path.startsWith('/v1/admin/jobs'))
        .map((route) => [`${route.method} ${route.path}`, route.permission]),
    );
    expect(actual).toEqual(expected);
    for (const permission of ['platform:jobs:read', 'platform:jobs:manage'] as const) {
      const holders = (Object.keys(SYSTEM_ROLES) as SystemRoleKey[]).filter((key) =>
        hasPermission(SYSTEM_ROLES[key].permissions, permission),
      );
      expect(holders, permission).toEqual(['PLATFORM_ADMIN']);
    }
  });

  it('notices plan, step 2: the notice routes need a user session and no permission', async () => {
    const noticeRoutes = routes
      .filter((route) => route.path.startsWith('/v1/notices'))
      .map((route) => `${route.method} ${route.path}`)
      .sort();
    expect(noticeRoutes).toEqual(
      [
        'GET /v1/notices',
        'GET /v1/notices/count',
        'POST /v1/notices/:id/read',
        'POST /v1/notices/read-all',
      ].sort(),
    );
    for (const route of routes.filter((r) => r.path.startsWith('/v1/notices'))) {
      expect(route, `${route.method} ${route.path}`).toMatchObject({
        authenticated: true,
        isPublic: false,
      });
      expect(route.permission).toBeUndefined();
      const path = route.path.replace(/:id/g, randomUUID());
      const method = route.method.toLowerCase() as 'get' | 'post';
      // Each tenant role reaches the route (an unknown id is 404, not 403).
      for (const key of ['TENANT_OWNER', 'TRAINER'] as const) {
        const response = await request(app.http)
          [method](path)
          .set('Authorization', `Bearer ${tokens.get(key)}`);
        expect(response.status, `${key} ${route.method} ${route.path}`).not.toBe(403);
        expect(response.status).not.toBe(401);
      }
      // A platform user outside an impersonation has no tenant (403).
      await request(app.http)
        [method](path)
        .set('Authorization', `Bearer ${tokens.get('PLATFORM_ADMIN')}`)
        .expect(403);
      await request(app.http)[method](path).expect(401);
    }
  });

  it('link scope routes reject a user token and public routes need nothing', async () => {
    for (const route of routes.filter((r) => r.linkScope !== undefined)) {
      const response = await request(app.http)
        [route.method.toLowerCase() as 'get' | 'post'](route.path)
        .set('Authorization', `Bearer ${tokens.get('TENANT_OWNER')}`)
        .send({});
      expect(response.status, `${route.method} ${route.path}`).toBe(401);
      expect(response.body.code).toBe('LINK_INVALID');
    }
    for (const route of routes.filter((r) => r.isPublic && r.method === 'GET')) {
      const response = await request(app.http).get(route.path);
      expect(response.status, `${route.method} ${route.path}`).not.toBe(401);
      expect(response.status).not.toBe(403);
    }
  });
});
