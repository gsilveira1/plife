import './lib/load-env';
import { consoleLogger, createSeedClient } from './lib/db';
import { importExercises, loadExerciseRows } from './lib/exercises-import';

/** Imports (or re-imports) the exercise library only. See `lib/exercises-import.ts` for the source URL. */
async function main(): Promise<void> {
  const prisma = createSeedClient();
  try {
    const rows = await loadExerciseRows(consoleLogger);
    const report = await importExercises(prisma, rows, consoleLogger);
    if (report.rejected > 0) process.exitCode = 2;
  } finally {
    await prisma.$disconnect();
  }
}

main().catch((error: unknown) => {
  console.error(error);
  process.exit(1);
});
