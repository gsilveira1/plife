import './lib/load-env';
import { consoleLogger, createSeedClient } from './lib/db';
import { importRepdbExercises, loadRepdbRows, loadRepdbTranslations } from './lib/repdb-import';

/**
 * Imports (or imports again) the RepDB exercise library with the pt-BR overlay (section 8.3).
 * Idempotent: upsert by `(source, sourceId)`. The images are a second step in the API:
 * `pnpm --filter @personallife/api media:import-repdb` (section 15.2.1).
 *   SEED_EXERCISES_FILE        a local copy of `exercises.json` (tests and offline runs)
 *   SEED_EXERCISES_PTBR_FILE   a different pt-BR overlay (default: `seeds/data/repdb-ptbr.json`)
 * Exit code 2 when a row is rejected, 1 on an error.
 */
async function main(): Promise<void> {
  const prisma = createSeedClient();
  try {
    const rows = await loadRepdbRows(consoleLogger);
    const translations = loadRepdbTranslations(consoleLogger);
    const report = await importRepdbExercises(prisma, rows, translations, consoleLogger);
    if (report.rejected > 0) process.exitCode = 2;
  } finally {
    await prisma.$disconnect();
  }
}

main().catch((error: unknown) => {
  console.error(error);
  process.exit(1);
});
