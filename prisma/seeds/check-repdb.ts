import './lib/load-env';
import { consoleLogger } from './lib/db';
import {
  countBodyParts,
  loadRepdbRows,
  loadRepdbTranslations,
  planRepdbImport,
} from './lib/repdb-import';

/**
 * Maps the full RepDB file without a database and prints the report (section 8.3).
 * Use it after a change of the pinned commit, of the mapping, or of the pt-BR overlay. The report also
 * gives the number of rows for each body part (`NONE` = a row without `body_part`).
 * Exit code 2 when a row is rejected or has no translation, 1 on an error.
 */
async function main(): Promise<void> {
  const rows = await loadRepdbRows(consoleLogger);
  const translations = loadRepdbTranslations(consoleLogger);
  const { report, exercises } = planRepdbImport(rows, translations, consoleLogger);
  consoleLogger.info('repdb: mapping check finished', {
    ...report,
    imported: undefined,
    bodyParts: countBodyParts(exercises),
  });
  if (report.rejected > 0 || report.untranslated > 0) process.exitCode = 2;
}

main().catch((error: unknown) => {
  console.error(error);
  process.exit(1);
});
