/**
 * Image import of the RepDB library (section 15.2.1). Run it after the text import (`pnpm db:seed` or
 * `pnpm --filter @personallife/api db:seed:exercises`):
 *   pnpm --filter @personallife/api build && pnpm --filter @personallife/api media:import-repdb
 * Steps: check the license hash, put each original into the raw bucket, create the platform
 * `ExerciseMedia` rows (PENDING), and send `media.process` for each PENDING RepDB item. When the queue
 * does not exist yet (no media worker), the rows stay PENDING for the worker sweep. Idempotent.
 * It uses `DATABASE_URL_ADMIN` (BYPASSRLS) for the platform rows, `DATABASE_URL` for the job queue, and
 * the media storage variables. Optional: `REPDB_SOURCE_DIR`, `REPDB_CACHE_DIR` (default: a private
 * directory in the user cache, see `repdb-media-env.ts`), `REPDB_IMPORT_CONCURRENCY`, `REPDB_MEDIA_ENQUEUE`.
 * It prints the report as JSON (also after a partial failure; see `runRepdbMediaCli`). Exit code 0: done.
 * 2: one or more exercises failed (see the report). 3: the license check failed (nothing was written).
 * 1: a different error.
 */
import '../load-env';
import 'reflect-metadata';

async function main(): Promise<number> {
  const { loadConfig } = await import('../config/app-config.js');
  const { createRootLogger } = await import('../telemetry/logger.js');
  const { PrismaPg } = await import('@prisma/adapter-pg');
  const { PrismaClient } = await import('../generated/prisma/client.js');
  const { createObjectStorage } = await import('../media/media.module.js');
  const { parseRepdbMediaEnv } = await import('../admin/repdb/repdb-media-env.js');
  const { RepdbSnapshot } = await import('../admin/repdb/repdb-snapshot.js');
  const { createPgBossMediaJobSender } = await import('../admin/repdb/media-job-sender.js');
  const { importRepdbMedia } = await import('../admin/repdb/repdb-media-import.js');
  const { runRepdbMediaCli } = await import('../admin/repdb/repdb-media-cli.js');

  const config = loadConfig();
  if (!config.MEDIA_ENABLED) {
    throw new Error('MEDIA_ENABLED=false: the RepDB image import needs the media storage');
  }
  const options = parseRepdbMediaEnv();
  const logger = createRootLogger(config.LOG_LEVEL).child({ module: 'repdb-media' });
  if (!config.DATABASE_URL_ADMIN) throw new Error('DATABASE_URL_ADMIN is not set');
  const db = new PrismaClient({
    adapter: new PrismaPg({ connectionString: config.DATABASE_URL_ADMIN, max: 2 }),
  });
  const jobs = options.REPDB_MEDIA_ENQUEUE
    ? await createPgBossMediaJobSender(config.DATABASE_URL, logger)
    : null;
  return runRepdbMediaCli({
    run: () =>
      importRepdbMedia({
        db,
        storage: createObjectStorage(config),
        snapshot: new RepdbSnapshot({
          sourceDir: options.REPDB_SOURCE_DIR,
          cacheDir: options.REPDB_CACHE_DIR,
          logger,
        }),
        jobs,
        logger,
        concurrency: options.REPDB_IMPORT_CONCURRENCY,
      }),
    // The import returned, so all its workers ended: the connections can close now.
    close: async () => {
      try {
        await jobs?.close();
      } finally {
        await db.$disconnect();
      }
    },
    print: (line) => process.stdout.write(`${line}\n`),
    logger,
  });
}

main()
  .then((code) => {
    process.exitCode = code;
  })
  .catch((error: unknown) => {
    console.error(error);
    process.exit(1);
  });
