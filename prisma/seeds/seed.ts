import './lib/load-env';
import { consoleLogger, createSeedClient } from './lib/db';
import { importRepdbExercises, loadRepdbRows, loadRepdbTranslations } from './lib/repdb-import';
import { seedPlatform } from './lib/platform';

/**
 * Platform seed (idempotent): system roles, platform config, the anamnesis template, the first platform
 * admin (`SEED_ADMIN_EMAIL` and `SEED_ADMIN_PASSWORD`), and the RepDB exercise library with the pt-BR overlay
 * (section 8.3, item 29: the library is only RepDB). Set `SEED_EXERCISES_FILE` to import from a local copy of
 * `exercises.json` (CI) and `SEED_EXERCISES_SKIP=true` to skip the library. The images are a second step:
 * `pnpm --filter @personallife/api media:import-repdb`.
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
      const rows = await loadRepdbRows(consoleLogger);
      const translations = loadRepdbTranslations(consoleLogger);
      await importRepdbExercises(prisma, rows, translations, consoleLogger);
    }
  } finally {
    await prisma.$disconnect();
  }
}

main().catch((error: unknown) => {
  console.error(error);
  process.exit(1);
});
