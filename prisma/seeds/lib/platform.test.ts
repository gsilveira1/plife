import { describe, expect, it } from 'vitest';
import type { PrismaClient } from '../../generated/client/client';
import type { SeedLogger } from './db';
import { seedPlatformAdmin } from './platform';

const logger: SeedLogger = { info: () => undefined, warn: () => undefined };
const prisma = {} as PrismaClient;

describe('seedPlatformAdmin', () => {
  it('names the variables and the file to set when the admin is required and missing', async () => {
    const run = seedPlatformAdmin(prisma, logger, {}, { requireAdmin: true });
    await expect(run).rejects.toThrow(/SEED_ADMIN_EMAIL and SEED_ADMIN_PASSWORD are required/);
    await expect(run).rejects.toThrow(/apps\/api\/\.env/);
  });

  it('skips the admin with a warning when it is not required', async () => {
    const warnings: string[] = [];
    await seedPlatformAdmin(
      prisma,
      { ...logger, warn: (message) => void warnings.push(message) },
      {},
      { requireAdmin: false },
    );
    expect(warnings).toHaveLength(1);
  });
});
