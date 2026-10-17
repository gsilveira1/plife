import { readFile } from 'node:fs/promises';
import { mapExercise } from '@personallife/contracts';
import type { ExerciseImportResult, RawExercise } from '@personallife/contracts';
import type { PrismaClient } from '../generated/prisma/client';

/** The full base is about 1 MB; a larger body is not the base. */
export const MAX_IMPORT_BYTES = 20 * 1024 * 1024;

export interface ImportLogger {
  warn(data: Record<string, unknown>, message: string): void;
}

/** Reads the rows of the CC0 base from a local file or from the download URL (section 8.3). */
export async function loadExerciseRows(
  source: { file?: string | undefined; url: string },
  fetchImpl: typeof fetch = fetch,
): Promise<RawExercise[]> {
  let text: string;
  if (source.file) {
    text = await readFile(source.file, 'utf8');
  } else {
    const response = await fetchImpl(source.url);
    if (!response.ok) throw new Error(`Download failed: HTTP ${response.status}`);
    const declared = Number(response.headers.get('content-length') ?? '0');
    if (declared > MAX_IMPORT_BYTES) throw new Error('Download refused: the file is too large');
    text = await response.text();
  }
  if (text.length > MAX_IMPORT_BYTES) throw new Error('Import refused: the file is too large');
  const parsed: unknown = JSON.parse(text);
  if (!Array.isArray(parsed)) throw new Error('The exercises file must contain a JSON array');
  return parsed as RawExercise[];
}

/**
 * Upserts the platform rows by `(source, sourceId)`, like the seed. A bad row never stops the import:
 * it is counted and logged with its index (no content).
 */
export interface ImportOptions {
  /**
   * True inside a transaction: an upsert error stops the import and goes to the caller.
   * PostgreSQL refuses each statement after an error in a transaction, so the import cannot continue.
   */
  stopOnDatabaseError?: boolean;
}

export async function importExerciseRows(
  db: Pick<PrismaClient, 'exercise'>,
  rows: RawExercise[],
  logger: ImportLogger,
  options: ImportOptions = {},
): Promise<ExerciseImportResult> {
  const report: ExerciseImportResult = {
    total: rows.length,
    imported: 0,
    rejected: 0,
    unmappedValues: {},
  };
  for (const [index, raw] of rows.entries()) {
    const result = mapExercise(raw);
    for (const value of result.unmapped)
      report.unmappedValues[value] = (report.unmappedValues[value] ?? 0) + 1;
    if (!result.exercise) {
      report.rejected += 1;
      logger.warn({ index, reason: result.error }, 'exercise import: row rejected');
      continue;
    }
    const { source, sourceId, ...data } = result.exercise;
    try {
      await db.exercise.upsert({
        where: { source_sourceId: { source, sourceId } },
        create: { source, sourceId, tenantId: null, ...data },
        update: data,
      });
      report.imported += 1;
    } catch (error) {
      if (options.stopOnDatabaseError) throw error;
      report.rejected += 1;
      logger.warn({ index, err: error }, 'exercise import: upsert failed');
    }
  }
  return report;
}
