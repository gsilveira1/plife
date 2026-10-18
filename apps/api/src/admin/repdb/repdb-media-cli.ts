import { RepdbLicenseError } from './repdb-license';
import type { RepdbMediaReport } from './repdb-media-import';

/** Exit codes of `media:import-repdb`. */
export const REPDB_EXIT = { done: 0, error: 1, failures: 2, license: 3 } as const;

export interface RepdbMediaCliDeps {
  /** The import. It returns only after all its workers ended (`runPool`). */
  run: () => Promise<RepdbMediaReport>;
  /** Closes the job sender and the database connection. */
  close: () => Promise<void>;
  /** Writes one line to the standard output. */
  print: (line: string) => void;
  logger: { error(data: Record<string, unknown>, message: string): void };
}

/**
 * The steps of the script `import-repdb-media.ts` (R-A6):
 * 1. Run the import. The connections stay open until the import and all its workers end.
 * 2. Print the report as one JSON line. When the import did not start (license, database), print
 *    an error report with the error name and message.
 * 3. Close the connections, also after an error.
 * Exit code: 0 done, 2 one or more exercises failed, 3 the license check failed, 1 a different error.
 */
export async function runRepdbMediaCli(deps: RepdbMediaCliDeps): Promise<number> {
  let code: number;
  try {
    const report = await deps.run();
    deps.print(JSON.stringify(report));
    code = report.failedExercises > 0 ? REPDB_EXIT.failures : REPDB_EXIT.done;
  } catch (error) {
    if (error instanceof RepdbLicenseError) {
      deps.logger.error({ err: error }, 'repdb media: license check failed, nothing was written');
      code = REPDB_EXIT.license;
    } else {
      deps.logger.error({ err: error }, 'repdb media: the import stopped');
      const failure = error instanceof Error ? error : new Error(String(error));
      deps.print(JSON.stringify({ error: { name: failure.name, message: failure.message } }));
      code = REPDB_EXIT.error;
    }
  }
  try {
    await deps.close();
  } catch (error) {
    deps.logger.error({ err: error }, 'repdb media: the connections could not be closed');
    code = REPDB_EXIT.error;
  }
  return code;
}
