/**
 * Image import of the RepDB library (section 15.2.1). Run it after the text import (`pnpm db:seed` or
 * `pnpm --filter @personallife/api db:seed:exercises`):
 *   pnpm --filter @personallife/api build && pnpm --filter @personallife/api media:import-repdb
 * Steps: check the license hash, put each original into the raw bucket, create the platform
 * `ExerciseMedia` rows (PENDING), and send `media.process` for each PENDING RepDB item. When the queue
 * does not exist yet (no media worker), the rows stay PENDING for the worker sweep. Idempotent.
 * It uses `DATABASE_URL_ADMIN` (BYPASSRLS) for the platform rows, `DATABASE_URL` for the job queue, and
 * the media storage variables. Optional: `REPDB_SOURCE_DIR`, `REPDB_CACHE_DIR`,
 * `REPDB_IMPORT_CONCURRENCY`, `REPDB_MEDIA_ENQUEUE`.
 * It prints the report as JSON. Exit code 0: done. 2: one or more exercises failed (see the report).
 * 3: the license check failed (nothing was written). 1: a different error.
 */
import '../load-env';
import 'reflect-metadata';

const EXIT_FAILURES = 2;
const EXIT_LICENSE = 3;

async function main(): Promise<number> {
  const { loadConfig } = await import('../config/app-config.js');
  const { createRootLogger } = await import('../telemetry/logger.js');
  const { PrismaPg } = await import('@prisma/adapter-pg');
  const { PrismaClient } = await import('../generated/prisma/client.js');
  const { createObjectStorage } = await import('../media/media.module.js');
  const { parseRepdbMediaEnv } = await import('../admin/repdb/repdb-media-env.js');
  const { RepdbSnapshot } = await import('../admin/repdb/repdb-snapshot.js');
  const { RepdbLicenseError } = await import('../admin/repdb/repdb-license.js');
  const { createPgBossMediaJobSender } = await import('../admin/repdb/media-job-sender.js');
  const { importRepdbMedia } = await import('../admin/repdb/repdb-media-import.js');

  const config = loadConfig();
  const options = parseRepdbMediaEnv();
  const logger = createRootLogger(config.LOG_LEVEL).child({ module: 'repdb-media' });
  if (!config.DATABASE_URL_ADMIN) throw new Error('DATABASE_URL_ADMIN is not set');
  const db = new PrismaClient({
    adapter: new PrismaPg({ connectionString: config.DATABASE_URL_ADMIN, max: 2 }),
  });
  const jobs = options.REPDB_MEDIA_ENQUEUE
    ? await createPgBossMediaJobSender(config.DATABASE_URL)
    : null;
  try {
    const report = await importRepdbMedia({
      db,
      storage: createObjectStorage(config),
      snapshot: new RepdbSnapshot({
        sourceDir: options.REPDB_SOURCE_DIR,
        cacheDir: options.REPDB_CACHE_DIR,
      }),
      jobs,
      logger,
      concurrency: options.REPDB_IMPORT_CONCURRENCY,
    });
    process.stdout.write(`${JSON.stringify(report)}\n`);
    return report.failedExercises > 0 ? EXIT_FAILURES : 0;
  } catch (error) {
    if (error instanceof RepdbLicenseError) {
      logger.error({ err: error }, 'repdb media: license check failed, nothing was written');
      return EXIT_LICENSE;
    }
    throw error;
  } finally {
    await jobs?.close();
    await db.$disconnect();
  }
}

main()
  .then((code) => {
    process.exitCode = code;
  })
  .catch((error: unknown) => {
    console.error(error);
    process.exit(1);
  });
