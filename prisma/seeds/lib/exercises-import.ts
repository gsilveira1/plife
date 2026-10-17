import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import type { PrismaClient } from '../../generated/client/client';
import type { SeedLogger } from './db';
import { mapExercise } from './exercise-mapper';
import type { RawExercise } from './exercise-mapper';

/** Documented source (CC0 1.0): https://github.com/gugeldev/exercicios-bd-ptbr */
export const EXERCISES_URL =
  'https://raw.githubusercontent.com/gugeldev/exercicios-bd-ptbr/main/exercises/exercises-ptbr-full-translation.json';
export const CACHE_DIR = path.join(__dirname, '..', '.cache');
export const CACHE_FILE = path.join(CACHE_DIR, 'exercises-ptbr-full-translation.json');

export interface ImportReport {
  total: number;
  imported: number;
  rejected: number;
  unmappedValues: Record<string, number>;
}

/** Reads the rows from `SEED_EXERCISES_FILE`, else from the cache, else downloads into the cache. */
export async function loadExerciseRows(
  logger: SeedLogger,
  env: NodeJS.ProcessEnv = process.env,
): Promise<RawExercise[]> {
  const override = env['SEED_EXERCISES_FILE'];
  if (override) {
    logger.info('exercises: reading file', { file: override });
    return parseRows(readFileSync(override, 'utf8'));
  }
  if (!existsSync(CACHE_FILE)) {
    logger.info('exercises: downloading', { url: EXERCISES_URL });
    const response = await fetch(EXERCISES_URL);
    if (!response.ok) throw new Error(`Download failed: HTTP ${response.status} ${EXERCISES_URL}`);
    const body = await response.text();
    parseRows(body);
    mkdirSync(CACHE_DIR, { recursive: true });
    writeFileSync(CACHE_FILE, body);
  } else {
    logger.info('exercises: using cache', { file: CACHE_FILE });
  }
  return parseRows(readFileSync(CACHE_FILE, 'utf8'));
}

function parseRows(text: string): RawExercise[] {
  const parsed: unknown = JSON.parse(text);
  if (!Array.isArray(parsed)) throw new Error('The exercises file must contain a JSON array');
  return parsed as RawExercise[];
}

/** Upserts the rows by `(source, sourceId)` so that a new version of the base can be imported again. */
export async function importExercises(
  prisma: PrismaClient,
  rows: RawExercise[],
  logger: SeedLogger,
): Promise<ImportReport> {
  const report: ImportReport = { total: rows.length, imported: 0, rejected: 0, unmappedValues: {} };
  for (const [index, raw] of rows.entries()) {
    const result = mapExercise(raw);
    for (const value of result.unmapped)
      report.unmappedValues[value] = (report.unmappedValues[value] ?? 0) + 1;
    if (!result.exercise) {
      report.rejected += 1;
      logger.warn('exercises: row rejected', { index, reason: result.error });
      continue;
    }
    const { source, sourceId, ...data } = result.exercise;
    try {
      await prisma.exercise.upsert({
        where: { source_sourceId: { source, sourceId } },
        create: { source, sourceId, tenantId: null, ...data },
        update: data,
      });
      report.imported += 1;
    } catch (error) {
      report.rejected += 1;
      logger.warn('exercises: upsert failed', {
        index,
        sourceId,
        error: error instanceof Error ? error.message : String(error),
      });
    }
  }
  logger.info('exercises: import finished', { ...report });
  return report;
}
