import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient } from '../../generated/client/client';

/**
 * Prisma client for the seeds. Uses `DATABASE_URL_MIGRATE` (the owner, with BYPASSRLS or superuser),
 * because the platform rows have `tenantId` NULL and the RLS policies reject their insert for the API role.
 */
export function createSeedClient(
  url = process.env['DATABASE_URL_MIGRATE'] ?? process.env['DATABASE_URL'],
): PrismaClient {
  if (!url) throw new Error('Set DATABASE_URL_MIGRATE (or DATABASE_URL) to run the seeds');
  return new PrismaClient({ adapter: new PrismaPg({ connectionString: url }) });
}

export interface SeedLogger {
  info(message: string, data?: Record<string, unknown>): void;
  warn(message: string, data?: Record<string, unknown>): void;
}

/** Plain JSON lines on stdout. The seeds never print personal data. */
export const consoleLogger: SeedLogger = {
  info: (message, data) =>
    process.stdout.write(`${JSON.stringify({ level: 'info', message, ...data })}\n`),
  warn: (message, data) =>
    process.stderr.write(`${JSON.stringify({ level: 'warn', message, ...data })}\n`),
};
