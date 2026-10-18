import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import {
  REPDB_COMMIT,
  REPDB_EXERCISES_URL,
  RepdbTranslationFile,
  mapRepdbExercise,
  parseRepdbDataset,
} from '@personallife/contracts';
import type {
  MappedRepdbExercise,
  RawRepdbExercise,
  RepdbTranslation,
} from '@personallife/contracts';
import type { PrismaClient } from '../../generated/client/client';
import type { SeedLogger } from './db';

/**
 * Import of the RepDB library (architecture v1.3, sections 8.3 and 15.2.1). The data file comes from the
 * pinned commit `REPDB_COMMIT`. The seeds never commit it: they download it into the gitignored cache.
 * The pt-BR overlay (`data/repdb-ptbr.json`) is in the repository. Do not publish it as a dataset
 * (RepDB Free Tier License v1.0, term 3).
 */
export const CACHE_DIR = path.join(__dirname, '..', '.cache');
export const CACHE_FILE = path.join(CACHE_DIR, `repdb-${REPDB_COMMIT}.json`);
export const PTBR_FILE = path.join(__dirname, '..', 'data', 'repdb-ptbr.json');

export interface RepdbImportReport {
  total: number;
  imported: number;
  rejected: number;
  /** Rows without a pt-BR translation. They keep the English text. */
  untranslated: number;
  unmappedValues: Record<string, number>;
}

export interface RepdbImportPlan {
  report: RepdbImportReport;
  exercises: MappedRepdbExercise[];
}

/**
 * Reads the RepDB rows from `SEED_EXERCISES_FILE` (tests and offline runs), else from the cache, else
 * downloads the file of the pinned commit into the cache. The download is parsed before it is cached.
 */
export async function loadRepdbRows(
  logger: SeedLogger,
  env: NodeJS.ProcessEnv = process.env,
  fetchImpl: typeof fetch = fetch,
  cacheFile: string = CACHE_FILE,
): Promise<RawRepdbExercise[]> {
  const override = env['SEED_EXERCISES_FILE'];
  if (override) {
    logger.info('repdb: reading file', { file: override });
    return parseRows(readFileSync(override, 'utf8'));
  }
  if (existsSync(cacheFile)) {
    logger.info('repdb: using cache', { file: cacheFile });
    return parseRows(readFileSync(cacheFile, 'utf8'));
  }
  logger.info('repdb: downloading', { url: REPDB_EXERCISES_URL });
  const response = await fetchImpl(REPDB_EXERCISES_URL);
  if (!response.ok) {
    throw new Error(`Download failed: HTTP ${response.status} ${REPDB_EXERCISES_URL}`);
  }
  const body = await response.text();
  const rows = parseRows(body);
  mkdirSync(path.dirname(cacheFile), { recursive: true });
  writeFileSync(cacheFile, body);
  return rows;
}

function parseRows(text: string): RawRepdbExercise[] {
  return parseRepdbDataset(JSON.parse(text) as unknown);
}

/**
 * Reads the pt-BR overlay from `SEED_EXERCISES_PTBR_FILE`, else from `data/repdb-ptbr.json`.
 * Throws when the file does not have the overlay shape. Logs a warning when the overlay was made
 * from a different commit, because some texts can then be out of date.
 */
export function loadRepdbTranslations(
  logger: SeedLogger,
  env: NodeJS.ProcessEnv = process.env,
): Record<string, RepdbTranslation> {
  const file = env['SEED_EXERCISES_PTBR_FILE'] || PTBR_FILE;
  const parsed = RepdbTranslationFile.safeParse(JSON.parse(readFileSync(file, 'utf8')) as unknown);
  if (!parsed.success) {
    throw new Error(`The pt-BR overlay ${file} is not valid: ${parsed.error.issues[0]?.message}`);
  }
  if (parsed.data.commit !== REPDB_COMMIT) {
    logger.warn('repdb: the pt-BR overlay is from a different commit', {
      overlayCommit: parsed.data.commit,
      pinnedCommit: REPDB_COMMIT,
    });
  }
  logger.info('repdb: pt-BR overlay loaded', {
    file,
    translations: Object.keys(parsed.data.exercises).length,
  });
  return parsed.data.exercises;
}

/** Maps all the rows without a database. The import and the mapping check use it. */
export function planRepdbImport(
  rows: RawRepdbExercise[],
  translations: Record<string, RepdbTranslation>,
  logger: SeedLogger,
): RepdbImportPlan {
  const report: RepdbImportReport = {
    total: rows.length,
    imported: 0,
    rejected: 0,
    untranslated: 0,
    unmappedValues: {},
  };
  const exercises: MappedRepdbExercise[] = [];
  for (const [index, raw] of rows.entries()) {
    const id = typeof raw.id === 'string' ? raw.id.trim() : '';
    const result = mapRepdbExercise(
      raw,
      Object.hasOwn(translations, id) ? translations[id] : undefined,
    );
    for (const value of result.unmapped) {
      report.unmappedValues[value] = (report.unmappedValues[value] ?? 0) + 1;
    }
    if (!result.exercise) {
      report.rejected += 1;
      logger.warn('repdb: row rejected', { index, reason: result.error });
      continue;
    }
    if (result.untranslated) report.untranslated += 1;
    exercises.push(result.exercise);
  }
  return { report, exercises };
}

/** The key of `countBodyParts` for a row without a body part. */
export const NO_BODY_PART = 'NONE';

/**
 * Counts the mapped rows for each body part (patch 2, section 8.3). The mapping check prints it, so a change
 * of the pinned commit that removes `body_part` from many rows is visible before the import.
 */
export function countBodyParts(exercises: readonly MappedRepdbExercise[]): Record<string, number> {
  const counts: Record<string, number> = {};
  for (const exercise of exercises) {
    const key = exercise.bodyPart ?? NO_BODY_PART;
    counts[key] = (counts[key] ?? 0) + 1;
  }
  return counts;
}

/**
 * Upserts the platform rows by `(source, sourceId)`, so that a new commit can be imported again
 * without duplicates. A failed upsert is counted and logged; the import continues with the next row.
 * The upsert never changes `active`: an exercise that the admin disabled stays disabled.
 */
export async function importRepdbExercises(
  prisma: Pick<PrismaClient, 'exercise'>,
  rows: RawRepdbExercise[],
  translations: Record<string, RepdbTranslation>,
  logger: SeedLogger,
): Promise<RepdbImportReport> {
  const { report, exercises } = planRepdbImport(rows, translations, logger);
  for (const exercise of exercises) {
    const { source, sourceId, ...data } = exercise;
    try {
      await prisma.exercise.upsert({
        where: { source_sourceId: { source, sourceId } },
        create: { source, sourceId, tenantId: null, ...data },
        update: data,
      });
      report.imported += 1;
    } catch (error) {
      report.rejected += 1;
      logger.warn('repdb: upsert failed', {
        sourceId,
        error: error instanceof Error ? error.message : String(error),
      });
    }
  }
  logger.info('repdb: import finished', { ...report });
  return report;
}
