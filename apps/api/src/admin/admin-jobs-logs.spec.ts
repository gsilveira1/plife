import { Writable } from 'node:stream';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import type { AuditService } from '../audit/audit.service';
import type { UserPrincipal } from '../authz/principal';
import { Clock } from '../common/clock';
import { loadConfig } from '../config/app-config';
import type { JobsService } from '../jobs/jobs.service';
import { createRootLogger } from '../telemetry/logger';
import type { PrismaService } from '../tenancy/prisma.service';
import type { AdminJobsBoss } from './admin-jobs-boss';
import { AdminJobsStore } from './admin-jobs-store';
import { AdminJobsService } from './admin-jobs.service';
import type { PlatformPrisma } from './platform-prisma';

/**
 * Finding P2-S9 (RC05): a database message can contain personal data (for example, the key values of a
 * unique violation). The logs of the jobs panel keep only `errorSummary` (the class name and the codes).
 */

const BASE = {
  NODE_ENV: 'development',
  DATABASE_URL: 'postgresql://u:p@localhost:1/db',
  DATABASE_URL_ADMIN: 'postgresql://a:p@localhost:1/db',
  JWT_PRIVATE_KEY: 'private',
  JWT_PUBLIC_KEY: 'public',
  PUBLIC_WEB_URL: 'http://localhost:4321',
  ENCRYPTION_MASTER_KEY: Buffer.alloc(32, 1).toString('base64'),
  LOG_LEVEL: 'silent',
};
const PERSONAL = 'pessoa@example.com';
const ADMIN = { kind: 'user', userId: 'a7c1c1d2-0000-4000-8000-000000000001' } as UserPrincipal;
const JOB_ID = '5d0b0d7e-3a8c-4c2a-9a55-0d6f5d1e2b01';

function databaseError(): Error {
  return Object.assign(
    new Error(`duplicate key value violates unique constraint: Key (email)=(${PERSONAL})`),
    { code: '23505' },
  );
}

const lines: Record<string, unknown>[] = [];

beforeAll(() => {
  createRootLogger(
    'info',
    new Writable({
      write(chunk: Buffer, _encoding, done) {
        lines.push(JSON.parse(chunk.toString('utf8')) as Record<string, unknown>);
        done();
      },
    }),
  );
});

afterAll(() => {
  createRootLogger('silent');
});

describe('jobs panel logs (finding P2-S9)', () => {
  it('a failed read of the pg-boss tables logs the codes, not the database message', async () => {
    const prisma = {
      base: {
        $queryRaw: vi
          .fn()
          .mockResolvedValueOnce([{ installed: true }])
          .mockRejectedValueOnce(databaseError()),
      },
    };
    const store = new AdminJobsStore(prisma as unknown as PrismaService);
    lines.length = 0;
    await expect(store.find('auth.mail', JOB_ID)).rejects.toThrow(/duplicate key/);
    const line = lines.find(
      (entry) => entry['msg'] === 'jobs panel: a read of the pg-boss tables failed',
    );
    expect(line).toMatchObject({ operation: 'find', errorName: 'Error', errorCodes: ['23505'] });
    expect(JSON.stringify(lines)).not.toContain(PERSONAL);
  });

  it('a failed action logs the codes, not the database message', async () => {
    const store = { find: vi.fn().mockRejectedValue(databaseError()) };
    const service = new AdminJobsService(
      loadConfig(BASE),
      store as unknown as AdminJobsStore,
      { enabled: true } as AdminJobsBoss,
      { state: 'running' } as JobsService,
      {} as PlatformPrisma,
      {} as AuditService,
      new Clock(),
    );
    lines.length = 0;
    await expect(
      service.retry(ADMIN, 'auth.mail', JOB_ID, 'Ticket 7: retry the e-mail'),
    ).rejects.toThrow(/duplicate key/);
    const line = lines.find((entry) => entry['msg'] === 'jobs panel action failed');
    expect(line).toMatchObject({ action: 'retry', outcome: 'error', errorCodes: ['23505'] });
    expect(JSON.stringify(lines)).not.toContain(PERSONAL);
  });
});
