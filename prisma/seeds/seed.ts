import './lib/load-env';
import { consoleLogger, createSeedClient } from './lib/db';
import { importExercises, loadExerciseRows } from './lib/exercises-import';
import { seedPlatform } from './lib/platform';

/**
 * Platform seed (idempotent): system roles, platform config, the anamnesis template, the first platform
 * admin (`SEED_ADMIN_EMAIL` and `SEED_ADMIN_PASSWORD`), and the exercise library.
 * Set `SEED_EXERCISES_FILE` to import from a local file (CI) and `SEED_EXERCISES_SKIP=true` to skip the library.
 */
async function main(): Promise<void> {
  const prisma = createSeedClient();
  try {
    await seedPlatform(prisma, consoleLogger, {
      adminEmail: process.env['SEED_ADMIN_EMAIL'],
      adminPassword: process.env['SEED_ADMIN_PASSWORD'],
      requireAdmin: process.env['NODE_ENV'] !== 'test',
      termsVersion: process.env['SEED_TERMS_VERSION'],
    });
    if (process.env['SEED_EXERCISES_SKIP'] !== 'true') {
      const rows = await loadExerciseRows(consoleLogger);
      await importExercises(prisma, rows, consoleLogger);
    }
  } finally {
    await prisma.$disconnect();
  }
}

main().catch((error: unknown) => {
  console.error(error);
  process.exit(1);
});
