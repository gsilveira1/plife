import { createHash, randomBytes } from 'node:crypto';
import { setTimeout as sleep } from 'node:timers/promises';
import type { INestApplication, Type } from '@nestjs/common';
import type { NestExpressApplication } from '@nestjs/platform-express';
import type { TestingModuleBuilder } from '@nestjs/testing';
import { PrismaPg } from '@prisma/adapter-pg';
import { Pool } from 'pg';
import type { DatabaseError } from 'pg';
import request from 'supertest';
import { inject } from 'vitest';
import { generate } from 'otplib';
import { AuthMailJobs } from '../../src/auth/auth-mail.jobs';
import { AuthMailQueue } from '../../src/auth/auth-mail.queue';
import type { AuthMailJobData } from '../../src/jobs/job-definitions';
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
  drop(options?: DropOptions): Promise<void>;
}

export interface DropOptions {
  /** The maximum time to wait for the other connections to the database to end. Default: 5 s. */
  graceMs?: number;
}

const DROP_GRACE_MS = 5_000;
const DROP_POLL_MS = 50;
const POOL_END_TIMEOUT_MS = 5_000;

/**
 * Creates a pg pool for a test. The pool logs the errors of its idle clients. A pool without an `error`
 * listener makes Node treat the loss of an idle connection as an uncaught exception.
 */
export function createTestPool(connectionString: string, max = 2): Pool {
  const pool = new Pool({ connectionString, max });
  pool.on('error', (error: Error) => {
    const code = (error as Partial<DatabaseError>).code ?? 'no code';
    console.warn(`[int] idle pg client error (${code}): ${error.message}`);
  });
  return pool;
}

/**
 * Ends the pool and waits until each client closed its socket. `Pool.end()` resolves when the list of
 * clients of the pool is empty, but the sockets of the removed clients close later (pg-pool 3). A FORCE drop
 * in this interval terminates the backend and sends `57P01` to a client in the middle of its end.
 */
export async function endPool(pool: Pool): Promise<void> {
  const open = pool.totalCount;
  let removed = 0;
  let timer: NodeJS.Timeout | undefined;
  const closed = new Promise<boolean>((resolve) => {
    if (open === 0) return resolve(true);
    pool.on('remove', () => {
      removed += 1;
      if (removed >= open) resolve(true);
    });
    timer = setTimeout(() => resolve(false), POOL_END_TIMEOUT_MS);
  });
  await pool.end();
  const allClosed = await closed;
  clearTimeout(timer);
  if (!allClosed) {
    console.warn(
      `[int] ${open - removed} of ${open} pg clients did not close in ${POOL_END_TIMEOUT_MS} ms`,
    );
  }
}

interface OpenConnection {
  application_name: string;
  usename: string;
  state: string | null;
}

/** Polls `pg_stat_activity` until no connection to `name` remains, or until the grace time ends. */
async function waitForConnectionsToEnd(
  maintenance: Pool,
  name: string,
  graceMs: number,
): Promise<OpenConnection[]> {
  const deadline = Date.now() + graceMs;
  for (;;) {
    const { rows } = await maintenance.query<OpenConnection>(
      'SELECT application_name, usename, state FROM pg_stat_activity WHERE datname = $1',
      [name],
    );
    if (rows.length === 0 || Date.now() >= deadline) return rows;
    await sleep(DROP_POLL_MS);
  }
}

function describeConnections(rows: OpenConnection[]): string {
  return rows
    .map(
      (row) =>
        `${row.application_name || '(no application_name)'}/${row.usename}/${row.state ?? '?'}`,
    )
    .join(', ');
}

function url(ctx: PgTestContext, user: string, db: string): string {
  return `postgresql://${user}:${ctx.password}@${ctx.host}:${ctx.port}/${db}`;
}

/** Clones the migrated and seeded template into a fresh database for one test file. */
export async function createTestDatabase(): Promise<TestDatabase> {
  const ctx = inject('pgTest');
  const name = `pl_test_${randomBytes(6).toString('hex')}`;
  const maintenance = createTestPool(url(ctx, ctx.ownerUser, ctx.maintenanceDb), 1);
  await maintenance.query(`CREATE DATABASE "${name}" TEMPLATE "${ctx.templateDb}"`);
  const ownerUrl = url(ctx, ctx.ownerUser, name);
  const ownerPool = createTestPool(ownerUrl, 2);
  const owner = new PrismaClient({ adapter: new PrismaPg({ connectionString: ownerUrl }) });
  return {
    name,
    ownerUrl,
    appUrl: url(ctx, ctx.appUser, name),
    adminUrl: url(ctx, ctx.adminUser, name),
    owner,
    ownerPool,
    /**
     * Drops the database. A connection that is still open at the FORCE drop receives `57P01`. If its client
     * has no `error` listener, the run fails with an uncaught exception. So the drop first waits a bounded
     * time for the other connections to end. Then it logs the connections that remain (a leak) and drops.
     */
    async drop(options: DropOptions = {}) {
      const graceMs = options.graceMs ?? DROP_GRACE_MS;
      try {
        await owner.$disconnect();
        await endPool(ownerPool);
        const open = await waitForConnectionsToEnd(maintenance, name, graceMs);
        if (open.length > 0) {
          console.warn(
            `[int] ${name}: ${open.length} connection(s) still open after ${graceMs} ms (leak): ` +
              describeConnections(open),
          );
        }
        await maintenance.query(`DROP DATABASE "${name}" WITH (FORCE)`);
      } finally {
        await endPool(maintenance);
      }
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
  const http = app.getHttpServer();
  databases.set(http as object, db);
  return { app, http, close: () => app.close() };
}

/** The database of each test app, so that `registerTrainer(http)` can plant the registration token. */
const databases = new WeakMap<object, TestDatabase>();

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

/**
 * Patch 2: an `auth.mail` queue that runs the job handler at once, in the request. The tests that read the
 * e-mails through a `MAIL_PORT` fake use it, so that they do not need pg-boss.
 */
export class InlineAuthMailQueue extends AuthMailQueue {
  constructor(private readonly jobs: AuthMailJobs) {
    super();
  }

  async enqueue(data: AuthMailJobData): Promise<boolean> {
    await this.jobs.handle(data);
    return true;
  }
}

/** Replaces the pg-boss queue of `auth.mail` with `InlineAuthMailQueue`. */
export function withInlineAuthMail(builder: TestingModuleBuilder): TestingModuleBuilder {
  return builder.overrideProvider(AuthMailQueue).useFactory({
    factory: (jobs: AuthMailJobs) => new InlineAuthMailQueue(jobs),
    inject: [AuthMailJobs],
  });
}

/** The open states of a pg-boss job. */
const OPEN_JOB_STATES = ['created', 'retry', 'active'];

/**
 * Patch 2 (S8, section 8.3): plants a known confirmation token on the pending registration of `email`,
 * through the owner connection, and returns the token. When the job runner of the app runs, the
 * `auth.mail` job writes its own token first; the helper waits until that job settles, so that the job does
 * not replace the planted hash.
 */
export async function plantRegistrationToken(db: TestDatabase, email: string): Promise<string> {
  const pending = await db.owner.pendingRegistration.findUniqueOrThrow({
    where: { email },
    select: { id: true },
  });
  const [table] = await db.owner.$queryRaw<{ present: boolean }[]>`
    SELECT to_regclass('pgboss.job') IS NOT NULL AS present`;
  if (table?.present) {
    const deadline = Date.now() + 30_000;
    for (;;) {
      const [row] = await db.owner.$queryRaw<{ open: number }[]>`
        SELECT count(*)::int AS open FROM pgboss.job
        WHERE name = 'auth.mail' AND data->>'subjectId' = ${pending.id}
          AND state::text = ANY(${OPEN_JOB_STATES})`;
      if ((row?.open ?? 0) === 0) break;
      if (Date.now() > deadline) throw new Error('Timeout: the auth.mail job did not settle');
      await sleep(100);
    }
  }
  const token = randomBytes(32).toString('base64url');
  await db.owner.pendingRegistration.update({
    where: { id: pending.id },
    data: { tokenHash: createHash('sha256').update(token).digest('hex') },
  });
  return token;
}

/**
 * Registers a trainer through the API (RN04, patch 2): `POST /v1/auth/register` (202), a planted token on
 * the pending row, then `POST /v1/auth/register/confirm` with the password. Returns the session.
 */
export async function registerTrainer(
  http: TestApp['http'],
  prefix = 'trainer',
): Promise<TrainerSession> {
  counter += 1;
  const email = `${prefix}-${Date.now()}-${counter}@test.local`;
  const password = 'StrongPassword123!';
  const db = databases.get(http as object);
  if (!db) throw new Error('registerTrainer needs an app of createTestApp');
  await request(http)
    .post('/v1/auth/register')
    .send({ name: `Trainer ${counter}`, email, acceptedTermsVersion: '2026-10' })
    .expect(202, { status: 'CONFIRMATION_SENT' });
  const token = await plantRegistrationToken(db, email);
  // Wave C: the person chooses the password on the confirmation page.
  const response = await request(http)
    .post('/v1/auth/register/confirm')
    .send({ token, password })
    .expect(200);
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
