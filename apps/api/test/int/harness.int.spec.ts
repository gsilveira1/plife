import { Client } from 'pg';
import type { DatabaseError } from 'pg';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { createTestDatabase, createTestPool, endPool } from './harness';
import type { TestDatabase } from './harness';

/**
 * Regression tests for the teardown of the test databases. A connection that is still open when `drop()`
 * runs `DROP DATABASE ... WITH (FORCE)` receives `57P01`. A pg client or pool without an `error` listener
 * then makes Node report an uncaught exception, and the run exits with code 1.
 */
describe('test database teardown (harness)', () => {
  let db: TestDatabase;

  beforeAll(async () => {
    db = await createTestDatabase();
  });

  afterAll(async () => {
    await db.drop();
  });

  async function databaseExists(name: string): Promise<boolean> {
    const rows = await db.owner.$queryRaw<{ found: number }[]>`
      SELECT 1 AS found FROM pg_database WHERE datname = ${name}`;
    return rows.length > 0;
  }

  /** A client that records its errors and its end, with an application name for `pg_stat_activity`. */
  async function probeClient(connectionString: string, applicationName: string) {
    const client = new Client({ connectionString, application_name: applicationName });
    const errors: DatabaseError[] = [];
    client.on('error', (error) => errors.push(error as DatabaseError));
    const ended = new Promise<void>((resolve) => client.once('end', () => resolve()));
    await client.connect();
    return { client, errors, ended };
  }

  it('endPool resolves only after each client of the pool closed its connection', async () => {
    const pool = createTestPool(db.ownerUrl, 2);
    let ended = 0;
    pool.on('connect', (client) => client.once('end', () => (ended += 1)));
    // Two queries at the same time open the two clients of the pool.
    await Promise.all([pool.query('SELECT pg_sleep(0.05)'), pool.query('SELECT pg_sleep(0.05)')]);
    expect(pool.totalCount).toBe(2);

    await endPool(pool);

    // `Pool.end()` alone resolves before the sockets close (pg-pool 3): `ended` is then 0.
    expect(ended).toBe(2);
  });

  it('drop waits for a connection that ends during the grace time, and the client gets no error', async () => {
    const other = await createTestDatabase();
    const probe = await probeClient(other.ownerUrl, 'harness-late-close');
    const timer = setTimeout(() => void probe.client.end(), 300);

    await other.drop();
    clearTimeout(timer);
    await probe.ended;

    expect(probe.errors).toEqual([]);
    expect(await databaseExists(other.name)).toBe(false);
  });

  it('drop logs a connection that does not end in the grace time, then drops the database', async () => {
    const other = await createTestDatabase();
    const probe = await probeClient(other.ownerUrl, 'harness-leak-probe');
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    try {
      await other.drop({ graceMs: 200 });
      await probe.ended;

      const logged = warn.mock.calls.map((call) => String(call[0])).join('\n');
      expect(logged).toContain(other.name);
      expect(logged).toContain('harness-leak-probe');
      expect(probe.errors[0]?.code).toBe('57P01');
      expect(await databaseExists(other.name)).toBe(false);
    } finally {
      warn.mockRestore();
    }
  });
});
