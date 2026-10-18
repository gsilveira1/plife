import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { RepdbTranslationFile, mapRepdbExercise, parseRepdbDataset } from '@personallife/contracts';
import type {
  ExerciseImportResult,
  RawRepdbExercise,
  RepdbTranslation,
} from '@personallife/contracts';
import type { PrismaClient } from '../generated/prisma/client';

/** The full RepDB file is about 2.3 MB; a larger body is not the file. */
export const MAX_IMPORT_BYTES = 20 * 1024 * 1024;

/**
 * The pt-BR overlay in the repository (`prisma/seeds/data/repdb-ptbr.json`). The path is the same from
 * `src/admin` and from `dist/admin`, and the API image copies `prisma/` (infra/docker/api.Dockerfile).
 */
export const DEFAULT_PTBR_FILE = path.resolve(
  __dirname,
  '..',
  '..',
  '..',
  '..',
  'prisma',
  'seeds',
  'data',
  'repdb-ptbr.json',
);

export interface ImportLogger {
  warn(data: Record<string, unknown>, message: string): void;
}

/** Reads the RepDB rows from a local file or from the URL of the pinned commit (section 8.3). */
export async function loadExerciseRows(
  source: { file?: string | undefined; url: string },
  fetchImpl: typeof fetch = fetch,
): Promise<RawRepdbExercise[]> {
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
  return parseRepdbDataset(JSON.parse(text) as unknown);
}

/** Reads the pt-BR overlay. Throws when the file does not have the overlay shape. */
export async function loadExerciseTranslations(
  file: string = DEFAULT_PTBR_FILE,
): Promise<Record<string, RepdbTranslation>> {
  const parsed = RepdbTranslationFile.safeParse(
    JSON.parse(await readFile(file, 'utf8')) as unknown,
  );
  if (!parsed.success) throw new Error('The pt-BR overlay of the exercises is not valid');
  return parsed.data.exercises;
}

export interface ImportOptions {
  /**
   * True inside a transaction: an upsert error stops the import and goes to the caller.
   * PostgreSQL refuses each statement after an error in a transaction, so the import cannot continue.
   */
  stopOnDatabaseError?: boolean;
}

/**
 * Upserts the platform rows by `(source, sourceId)`, like the seed (`prisma/seeds/lib/repdb-import.ts`).
 * A bad row never stops the import: it is counted and logged with its index (no content).
 * The upsert never changes `active`, so an exercise that the admin disabled stays disabled.
 */
export async function importExerciseRows(
  db: Pick<PrismaClient, 'exercise'>,
  rows: RawRepdbExercise[],
  translations: Record<string, RepdbTranslation>,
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
    const id = typeof raw.id === 'string' ? raw.id.trim() : '';
    const result = mapRepdbExercise(
      raw,
      Object.hasOwn(translations, id) ? translations[id] : undefined,
    );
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
