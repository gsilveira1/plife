import { randomBytes } from 'node:crypto';
import type { INestApplication, Type } from '@nestjs/common';
import type { NestExpressApplication } from '@nestjs/platform-express';
import type { TestingModuleBuilder } from '@nestjs/testing';
import { PrismaPg } from '@prisma/adapter-pg';
import { Pool } from 'pg';
import request from 'supertest';
import { inject } from 'vitest';
import { generate } from 'otplib';
import { Clock } from '../../src/common/clock';
import { PrismaClient } from '../../src/generated/prisma/client';
import type { PgTestContext } from './global-setup';

export interface TestDatabase {
  name: string;
  ownerUrl: string;
  appUrl: string;
  adminUrl: string;
  /** Superuser client that bypasses RLS: fixtures and assertions only. */
  owner: PrismaClient;
  ownerPool: Pool;
  drop(): Promise<void>;
}

function url(ctx: PgTestContext, user: string, db: string): string {
  return `postgresql://${user}:${ctx.password}@${ctx.host}:${ctx.port}/${db}`;
}

/** Clones the migrated and seeded template into a fresh database for one test file. */
export async function createTestDatabase(): Promise<TestDatabase> {
  const ctx = inject('pgTest');
  const name = `pl_test_${randomBytes(6).toString('hex')}`;
  const maintenance = new Pool({
    connectionString: url(ctx, ctx.ownerUser, ctx.maintenanceDb),
    max: 1,
  });
  await maintenance.query(`CREATE DATABASE "${name}" TEMPLATE "${ctx.templateDb}"`);
  const ownerUrl = url(ctx, ctx.ownerUser, name);
  const ownerPool = new Pool({ connectionString: ownerUrl, max: 2 });
  const owner = new PrismaClient({ adapter: new PrismaPg({ connectionString: ownerUrl }) });
  return {
    name,
    ownerUrl,
    appUrl: url(ctx, ctx.appUser, name),
    adminUrl: url(ctx, ctx.adminUser, name),
    owner,
    ownerPool,
    async drop() {
      await owner.$disconnect();
      await ownerPool.end();
      await maintenance.query(`DROP DATABASE "${name}" WITH (FORCE)`);
      await maintenance.end();
    },
  };
}

export interface TestApp {
  app: NestExpressApplication;
  http: ReturnType<INestApplication['getHttpServer']>;
  close(): Promise<void>;
}

export interface TestAppOptions {
  env?: Record<string, string>;
  override?: (builder: TestingModuleBuilder) => TestingModuleBuilder;
  /**
   * Loads feature modules to import next to `AppModule`. Wave 2 slices use it until the orchestrator
   * wires their module into `app.module.ts`. The loader runs after the environment is set, because some
   * modules read it on import. Nest loads a module that is already in `AppModule` only one time.
   */
  modules?: () => Promise<Type[]>;
}

/** Boots the API against `db` with test settings. The environment is set before the modules load. */
export async function createTestApp(
  db: TestDatabase,
  options: TestAppOptions = {},
): Promise<TestApp> {
  const ctx = inject('pgTest');
  Object.assign(process.env, {
    NODE_ENV: 'test',
    DATABASE_URL: db.appUrl,
    DATABASE_URL_ADMIN: db.adminUrl,
    JWT_PRIVATE_KEY: ctx.jwtPrivateKey,
    JWT_PUBLIC_KEY: ctx.jwtPublicKey,
    JWT_ISSUER: 'personallife-test',
    PUBLIC_WEB_URL: 'http://localhost:4321',
    CORS_ALLOWED_ORIGINS: 'http://localhost:4321',
    COOKIE_SECURE: 'false',
    ENCRYPTION_MASTER_KEY: ctx.masterKey,
    LOG_LEVEL: process.env['TEST_LOG_LEVEL'] ?? 'silent',
    THROTTLE_AUTH_LIMIT: '1000',
    THROTTLE_DEFAULT_LIMIT: '10000',
    THROTTLE_MEDIA_UPLOAD_LIMIT: '1000',
    ...options.env,
  });
  const { Test } = await import('@nestjs/testing');
  const { AppModule } = await import('../../src/app.module.js');
  const { configureApp } = await import('../../src/bootstrap.js');
  const extraModules = options.modules ? await options.modules() : [];
  let builder = Test.createTestingModule({ imports: [AppModule, ...extraModules] });
  if (options.override) builder = options.override(builder);
  const moduleRef = await builder.compile();
  const app = moduleRef.createNestApplication<NestExpressApplication>({
    bodyParser: false,
    logger: false,
  });
  configureApp(app);
  await app.init();
  return { app, http: app.getHttpServer(), close: () => app.close() };
}

export interface TrainerSession {
  accessToken: string;
  refreshCookie: string;
  userId: string;
  tenantId: string;
  email: string;
  password: string;
}

export function cookieFrom(response: request.Response, name: string): string | undefined {
  const raw = response.headers['set-cookie'];
  const cookies: string[] = Array.isArray(raw) ? raw : raw ? [raw] : [];
  const match = cookies.find((cookie) => cookie.startsWith(`${name}=`));
  return match?.split(';')[0];
}

/**
 * Clock with an offset. The API refuses a second use of one TOTP step (review S4), so a test that
 * verifies two codes moves the clock to the next step (`nextTotpStep`) and does not wait 30 s.
 */
export class OffsetClock extends Clock {
  offsetMs = 0;
  override now(): Date {
    return new Date(Date.now() + this.offsetMs);
  }
  nextTotpStep(): void {
    this.offsetMs += 30_000;
  }
  /** TOTP code of the current step of this clock. */
  totp(secret: string): Promise<string> {
    return generate({ secret, epoch: Math.floor(this.now().getTime() / 1000) });
  }
}

let counter = 0;

/** Registers a trainer through the API (RN04) and returns the session. */
export async function registerTrainer(
  http: TestApp['http'],
  prefix = 'trainer',
): Promise<TrainerSession> {
  counter += 1;
  const email = `${prefix}-${Date.now()}-${counter}@test.local`;
  const password = 'StrongPassword123!';
  const response = await request(http)
    .post('/v1/auth/register')
    .send({ name: `Trainer ${counter}`, email, password, acceptedTermsVersion: '2026-10' })
    .expect(201);
  const body = response.body as { accessToken: string; user: { id: string; tenantId: string } };
  return {
    accessToken: body.accessToken,
    refreshCookie: cookieFrom(response, 'pl_refresh')!,
    userId: body.user.id,
    tenantId: body.user.tenantId,
    email,
    password,
  };
}

/** Inserts a client with the superuser client (the clients CRUD is wave 2). */
export async function insertClient(
  db: TestDatabase,
  tenantId: string,
  trainerId: string,
  overrides: Partial<{
    name: string;
    modality: 'PRESENCIAL' | 'CONSULTORIA' | 'HIBRIDO';
    status: 'ACTIVE' | 'INACTIVE';
  }> = {},
): Promise<{ id: string }> {
  return db.owner.client.create({
    data: {
      tenantId,
      trainerId,
      name: overrides.name ?? 'Cliente Teste',
      modality: overrides.modality ?? 'PRESENCIAL',
      status: overrides.status ?? 'ACTIVE',
    },
    select: { id: true },
  });
}
