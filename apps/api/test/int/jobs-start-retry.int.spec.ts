import net from 'node:net';
import type { AddressInfo } from 'node:net';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { APP_CONFIG, loadConfig } from '../../src/config/app-config';
import type { JobsService as JobsServiceType } from '../../src/jobs/jobs.service';
import { createTestApp, createTestDatabase } from './harness';
import type { TestApp, TestDatabase } from './harness';

/**
 * Finding P2-A3: one failed `boss.start()` at boot must not stop the job runner (and `auth.mail`) for the
 * life of the process. The runner starts again with a limit and a backoff. `/health/ready` reports the
 * runner state when this process runs the scheduled jobs, and `/health/live` stays independent.
 */

const NEVER = '0 0 1 1 *';
const CRONS = {
  JOBS_CRON_ANAMNESIS_EXPIRE: NEVER,
  JOBS_CRON_CLIENTS_ANONYMIZE: NEVER,
  JOBS_CRON_IDEMPOTENCY_PURGE: NEVER,
  JOBS_CRON_REGISTRATIONS_PURGE: NEVER,
  JOBS_CRON_NOTICES_PURGE: NEVER,
};

/**
 * A TCP proxy to the test database on a fixed local port. While it is down, nothing listens on the port,
 * so each connection fails with `ECONNREFUSED` (a transient error). Then it forwards each connection.
 */
class FlakyProxy {
  private server: net.Server | undefined;
  private readonly sockets = new Set<net.Socket>();

  private constructor(
    readonly port: number,
    private readonly target: { host: string; port: number },
  ) {}

  static async create(target: { host: string; port: number }): Promise<FlakyProxy> {
    const probe = net.createServer();
    await new Promise<void>((resolve) => probe.listen(0, '127.0.0.1', resolve));
    const { port } = probe.address() as AddressInfo;
    await new Promise<void>((resolve) => probe.close(() => resolve()));
    return new FlakyProxy(port, target);
  }

  url(databaseUrl: string): string {
    const parsed = new URL(databaseUrl);
    parsed.hostname = '127.0.0.1';
    parsed.port = String(this.port);
    return parsed.toString();
  }

  async up(): Promise<void> {
    const server = net.createServer((client) => {
      const upstream = net.connect(this.target.port, this.target.host);
      for (const socket of [client, upstream]) {
        this.sockets.add(socket);
        socket.on('close', () => this.sockets.delete(socket));
        socket.on('error', () => {
          client.destroy();
          upstream.destroy();
        });
      }
      client.pipe(upstream).pipe(client);
    });
    await new Promise<void>((resolve) => server.listen(this.port, '127.0.0.1', resolve));
    this.server = server;
  }

  async close(): Promise<void> {
    for (const socket of this.sockets) socket.destroy();
    const server = this.server;
    this.server = undefined;
    if (server) await new Promise<void>((resolve) => server.close(() => resolve()));
  }
}

/**
 * The app config is read one time, when the test file imports `AppModule`. Each app of this file has other
 * settings, so each app reads the config again from the environment that `createTestApp` writes.
 */
function startApp(db: TestDatabase, env: Record<string, string>): Promise<TestApp> {
  return createTestApp(db, {
    env: { JOBS_ROLE: 'api', ...CRONS, ...env },
    override: (builder) => builder.overrideProvider(APP_CONFIG).useValue(loadConfig(process.env)),
  });
}

async function waitFor(check: () => boolean, what: string, timeoutMs = 30_000): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  while (!check()) {
    if (Date.now() > deadline) throw new Error(`Timeout: ${what}`);
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
}

describe('job runner start retries and readiness (finding P2-A3)', () => {
  describe('a database that fails first and then works', () => {
    let db: TestDatabase;
    let proxy: FlakyProxy;
    let app: TestApp;
    let jobs: JobsServiceType;

    beforeAll(async () => {
      db = await createTestDatabase();
      const { installJobsSchema } = await import('../../src/jobs/jobs-schema.js');
      await installJobsSchema(db.ownerUrl);
      const target = new URL(db.appUrl);
      proxy = await FlakyProxy.create({ host: target.hostname, port: Number(target.port) });
      app = await startApp(db, {
        DATABASE_URL: proxy.url(db.appUrl),
        JOBS_ENABLED: 'true',
        JOBS_START_RETRY_LIMIT: '5',
        JOBS_START_RETRY_DELAY_SECONDS: '1',
      });
      const { JobsService } = await import('../../src/jobs/jobs.service.js');
      jobs = app.app.get(JobsService);
    });

    afterAll(async () => {
      await app?.close();
      await proxy?.close();
      await db?.drop();
    });

    it('is not ready while the database is down, reports the runner, and live stays up', async () => {
      // The proxy also carries the API connection here, so the database check fails (503). The test with a
      // permanent error shows the `degraded` answer (200) when only the runner does not run.
      expect(jobs.state).toBe('starting');
      await request(app.http).get('/health/live').expect(200);
      const ready = await request(app.http).get('/health/ready').expect(503);
      expect(ready.body).toMatchObject({
        status: 'error',
        checks: { database: 'error', jobs: 'starting' },
      });
    });

    it('starts the runner again when the database works, and then it is ready', async () => {
      await proxy.up();
      await waitFor(() => jobs.state === 'running', 'the job runner runs');
      const ready = await request(app.http).get('/health/ready').expect(200);
      expect(ready.body).toEqual({ status: 'ok', checks: { database: 'ok', jobs: 'running' } });
    });
  });

  describe('a permanent start error', () => {
    let db: TestDatabase;
    let app: TestApp;
    let jobs: JobsServiceType;

    beforeAll(async () => {
      // No `db:jobs:install`: the pg-boss tables do not exist, so pg-boss refuses to start.
      db = await createTestDatabase();
      app = await startApp(db, {
        JOBS_ENABLED: 'true',
        JOBS_START_RETRY_LIMIT: '5',
        JOBS_START_RETRY_DELAY_SECONDS: '1',
      });
      const { JobsService } = await import('../../src/jobs/jobs.service.js');
      jobs = app.app.get(JobsService);
    });

    afterAll(async () => {
      await app?.close();
      await db?.drop();
    });

    it('does not retry, and readiness stays 200 with the degraded runner state', async () => {
      expect(jobs.state).toBe('failed');
      await request(app.http).get('/health/live').expect(200);
      const ready = await request(app.http).get('/health/ready').expect(200);
      expect(ready.body).toEqual({
        status: 'degraded',
        checks: { database: 'ok', jobs: 'failed' },
      });
    });
  });

  describe('a process that does not run the scheduled jobs', () => {
    let db: TestDatabase;
    let app: TestApp;

    beforeAll(async () => {
      db = await createTestDatabase();
      app = await startApp(db, { JOBS_ENABLED: 'false' });
    });

    afterAll(async () => {
      await app?.close();
      await db?.drop();
    });

    it('checks only the database', async () => {
      const ready = await request(app.http).get('/health/ready').expect(200);
      expect(ready.body).toEqual({ status: 'ok', checks: { database: 'ok' } });
    });
  });
});
