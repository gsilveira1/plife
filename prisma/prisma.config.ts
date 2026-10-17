import { createRequire } from 'node:module';
import path from 'node:path';
import { loadLocalEnv } from './seeds/lib/env';

/**
 * Prisma 7 configuration. Two callers load this file:
 * - the `@personallife/prisma` package (development: `pnpm --filter @personallife/prisma migrate`);
 * - the API image (`pnpm --filter @personallife/api db:migrate`), where `prisma` is a runtime dependency of `apps/api`.
 * The import of `prisma/config` resolves from this directory first and from `apps/api` as a fallback.
 * Migrations and seeds use `DATABASE_URL_MIGRATE` (the table owner, BYPASSRLS or superuser). The API uses `DATABASE_URL`.
 */
const here = __dirname;

// Local development: read apps/api/.env (the shell wins; never in production).
loadLocalEnv();

function loadDefineConfig(): (input: Record<string, unknown>) => unknown {
  const candidates = [
    path.join(here, 'package.json'),
    path.join(here, '..', 'apps', 'api', 'package.json'),
  ];
  for (const candidate of candidates) {
    try {
      return (
        createRequire(candidate)('prisma/config') as {
          defineConfig: (input: Record<string, unknown>) => unknown;
        }
      ).defineConfig;
    } catch {
      // Try the next location.
    }
  }
  throw new Error('Cannot resolve prisma/config from prisma/ or apps/api/');
}

export default loadDefineConfig()({
  schema: path.join(here, 'schema.prisma'),
  migrations: {
    path: path.join(here, 'migrations'),
    seed: `tsx ${path.join(here, 'seeds', 'seed.ts')}`,
  },
  datasource: {
    url:
      process.env['DATABASE_URL_MIGRATE'] ??
      process.env['DATABASE_URL'] ??
      'postgresql://unset:unset@localhost:5432/unset',
  },
});
