import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { REPDB_COMMIT, REPDB_EXERCISES_URL, REPDB_SOURCE } from '@personallife/contracts';
import type { RepdbTranslation } from '@personallife/contracts';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { PrismaClient } from '../../generated/client/client';
import type { SeedLogger } from './db';
import {
  NO_BODY_PART,
  PTBR_FILE,
  countBodyParts,
  importRepdbExercises,
  loadRepdbRows,
  loadRepdbTranslations,
  planRepdbImport,
} from './repdb-import';

const SAMPLE_FILE = path.join(__dirname, '..', 'exercises.sample.json');
const SAMPLE_IDS = [
  'ab-wheel-rollout',
  'crunches',
  'butterfly-stretch',
  'banded-adductor-stretch',
  'clean',
  'double-kettlebell-clean',
];

function recorder(): SeedLogger & { warnings: string[] } {
  const warnings: string[] = [];
  return { warnings, info: () => undefined, warn: (message) => void warnings.push(message) };
}

describe('loadRepdbRows', () => {
  let dir: string;
  beforeEach(() => {
    dir = mkdtempSync(path.join(os.tmpdir(), 'repdb-seed-'));
  });
  afterEach(() => rmSync(dir, { recursive: true, force: true }));

  it('reads the file of SEED_EXERCISES_FILE and never downloads', async () => {
    const fetchImpl = vi.fn<typeof fetch>();
    const rows = await loadRepdbRows(recorder(), { SEED_EXERCISES_FILE: SAMPLE_FILE }, fetchImpl);
    expect(rows.map((row) => row.id)).toEqual(SAMPLE_IDS);
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it('downloads the pinned commit into the cache, then reads the cache', async () => {
    const cacheFile = path.join(dir, 'nested', 'repdb.json');
    const body = readFileSync(SAMPLE_FILE, 'utf8');
    const fetchImpl = vi.fn<typeof fetch>().mockResolvedValue(new Response(body));
    const first = await loadRepdbRows(recorder(), {}, fetchImpl, cacheFile);
    expect(fetchImpl).toHaveBeenCalledWith(REPDB_EXERCISES_URL);
    expect(readFileSync(cacheFile, 'utf8')).toBe(body);
    const second = await loadRepdbRows(recorder(), {}, fetchImpl, cacheFile);
    expect(fetchImpl).toHaveBeenCalledTimes(1);
    expect(second).toEqual(first);
  });

  it('throws with the HTTP status of a failed download and writes no cache', async () => {
    const cacheFile = path.join(dir, 'repdb.json');
    const fetchImpl = vi
      .fn<typeof fetch>()
      .mockResolvedValue(new Response('not found', { status: 404 }));
    await expect(loadRepdbRows(recorder(), {}, fetchImpl, cacheFile)).rejects.toThrow(/HTTP 404/);
    expect(existsSync(cacheFile)).toBe(false);
  });

  it('refuses a download that is not the RepDB shape and writes no cache', async () => {
    const cacheFile = path.join(dir, 'repdb.json');
    const fetchImpl = vi.fn<typeof fetch>().mockResolvedValue(new Response('[]'));
    await expect(loadRepdbRows(recorder(), {}, fetchImpl, cacheFile)).rejects.toThrow(
      /JSON object/,
    );
    expect(existsSync(cacheFile)).toBe(false);
  });
});

describe('loadRepdbTranslations', () => {
  let dir: string;
  beforeEach(() => {
    dir = mkdtempSync(path.join(os.tmpdir(), 'repdb-ptbr-'));
  });
  afterEach(() => rmSync(dir, { recursive: true, force: true }));

  it('loads the committed overlay of the pinned commit (643 rows) without a warning', () => {
    const logger = recorder();
    const translations = loadRepdbTranslations(logger, {});
    expect(Object.keys(translations)).toHaveLength(643);
    expect(translations['ab-wheel-rollout']?.name).toBe('Abdominal com roda');
    expect(logger.warnings).toEqual([]);
  });

  it('warns when the overlay is from a different commit', () => {
    const file = path.join(dir, 'ptbr.json');
    const overlay = JSON.parse(readFileSync(PTBR_FILE, 'utf8')) as Record<string, unknown>;
    writeFileSync(file, JSON.stringify({ ...overlay, commit: 'a'.repeat(40) }));
    const logger = recorder();
    loadRepdbTranslations(logger, { SEED_EXERCISES_PTBR_FILE: file });
    expect(logger.warnings).toEqual(['repdb: the pt-BR overlay is from a different commit']);
  });

  it('throws for a file without the overlay shape', () => {
    const file = path.join(dir, 'ptbr.json');
    writeFileSync(file, JSON.stringify({ source: 'other', exercises: {} }));
    expect(() => loadRepdbTranslations(recorder(), { SEED_EXERCISES_PTBR_FILE: file })).toThrow(
      /not valid/,
    );
  });
});

describe('planRepdbImport', () => {
  it('maps the sample with the committed overlay: no rejected row, no unmapped value', async () => {
    const rows = await loadRepdbRows(recorder(), { SEED_EXERCISES_FILE: SAMPLE_FILE });
    const { report, exercises } = planRepdbImport(
      rows,
      loadRepdbTranslations(recorder(), {}),
      recorder(),
    );
    expect(report).toEqual({
      total: 6,
      imported: 0,
      rejected: 0,
      untranslated: 0,
      unmappedValues: {},
    });
    const byId = new Map(exercises.map((exercise) => [exercise.sourceId, exercise]));
    expect(byId.get('ab-wheel-rollout')).toMatchObject({
      source: REPDB_SOURCE,
      name: 'Abdominal com roda',
      nameEn: 'Ab Wheel Rollout',
      description: expect.stringMatching(/^Exercício de core/),
      equipment: 'OTHER',
      tags: ['core_focus'],
      met: 6,
      bodyPart: 'CORE',
    });
    expect(byId.get('crunches')).toMatchObject({ equipment: 'BODY_ONLY', level: 'BEGINNER' });
    expect(byId.get('butterfly-stretch')).toMatchObject({
      name: 'Alongamento borboleta',
      category: 'STRETCHING',
      equipment: 'BODY_ONLY',
      force: 'STATIC',
    });
    expect(byId.get('banded-adductor-stretch')).toMatchObject({
      equipment: 'BANDS',
      isUnilateral: true,
      primaryMuscles: ['ADDUCTORS'],
      secondaryMuscles: ['HAMSTRINGS'],
    });
    expect(byId.get('clean')).toMatchObject({
      bodyPart: 'FULL_BODY',
      category: 'OLYMPIC_WEIGHTLIFTING',
      force: 'DYNAMIC',
      equipment: 'BARBELL',
    });
    expect(byId.get('double-kettlebell-clean')).toMatchObject({
      level: 'EXPERT',
      equipment: 'KETTLEBELLS',
    });
    for (const exercise of exercises) {
      expect(exercise.instructions.length).toBeGreaterThan(0);
      expect(exercise.tips.length).toBeGreaterThan(0);
    }
  });

  it('counts a row without a translation and a rejected row, and keeps the others', () => {
    const translations: Record<string, RepdbTranslation> = {
      a: { name: 'Exercício A', instructions: ['Passo'], tips: [] },
    };
    const logger = recorder();
    const { report, exercises } = planRepdbImport(
      [{ id: 'a', name_en: 'A' }, { id: 'b', name_en: 'B' }, { name_en: 'No id' }],
      translations,
      logger,
    );
    expect(exercises.map((exercise) => [exercise.sourceId, exercise.name])).toEqual([
      ['a', 'Exercício A'],
      ['b', 'B'],
    ]);
    expect(report).toMatchObject({ total: 3, rejected: 1, untranslated: 1 });
    expect(report.unmappedValues).toEqual({ 'translation=missing': 1 });
    expect(logger.warnings).toEqual(['repdb: row rejected']);
  });

  it('does not read a translation from the prototype of the overlay object', () => {
    const { exercises } = planRepdbImport(
      [{ id: 'toString', name_en: 'To String' }],
      {},
      recorder(),
    );
    expect(exercises[0]?.name).toBe('To String');
  });
});

describe('countBodyParts', () => {
  it('counts the rows of the sample for each body part, and a row without one as NONE', async () => {
    const rows = await loadRepdbRows(recorder(), { SEED_EXERCISES_FILE: SAMPLE_FILE });
    const { exercises } = planRepdbImport(
      [...rows, { id: 'no-body-part', name_en: 'No body part' }],
      loadRepdbTranslations(recorder(), {}),
      recorder(),
    );
    expect(countBodyParts(exercises)).toEqual({
      CORE: 2,
      UPPER_LEGS: 2,
      FULL_BODY: 1,
      SHOULDERS: 1,
      [NO_BODY_PART]: 1,
    });
  });
});

describe('importRepdbExercises', () => {
  const translations: Record<string, RepdbTranslation> = {
    a: { name: 'Exercício A', instructions: [], tips: [] },
  };

  it('upserts each row by (source, sourceId) as a platform row and never changes active', async () => {
    const upsert = vi.fn().mockResolvedValue({});
    const prisma = { exercise: { upsert } } as unknown as Pick<PrismaClient, 'exercise'>;
    const report = await importRepdbExercises(
      prisma,
      [{ id: 'a', name_en: 'A', met: 4, body_part: 'lower_legs' }],
      translations,
      recorder(),
    );
    expect(report).toMatchObject({ total: 1, imported: 1, rejected: 0 });
    const args = upsert.mock.calls[0]![0] as {
      where: unknown;
      create: Record<string, unknown>;
      update: Record<string, unknown>;
    };
    expect(args.where).toEqual({ source_sourceId: { source: REPDB_SOURCE, sourceId: 'a' } });
    expect(args.create).toMatchObject({
      source: REPDB_SOURCE,
      sourceId: 'a',
      tenantId: null,
      name: 'Exercício A',
      nameEn: 'A',
      met: 4,
      bodyPart: 'LOWER_LEGS',
    });
    expect(args.update).toMatchObject({ bodyPart: 'LOWER_LEGS' });
    expect(args.update).not.toHaveProperty('active');
    expect(args.update).not.toHaveProperty('tenantId');
    expect(args.update).not.toHaveProperty('source');
  });

  it('counts a failed upsert, logs it, and continues with the next row', async () => {
    const upsert = vi.fn().mockRejectedValueOnce(new Error('boom')).mockResolvedValue({});
    const prisma = { exercise: { upsert } } as unknown as Pick<PrismaClient, 'exercise'>;
    const logger = recorder();
    const report = await importRepdbExercises(
      prisma,
      [
        { id: 'a', name_en: 'A' },
        { id: 'b', name_en: 'B' },
      ],
      translations,
      logger,
    );
    expect(upsert).toHaveBeenCalledTimes(2);
    expect(report).toMatchObject({ total: 2, imported: 1, rejected: 1 });
    expect(logger.warnings).toEqual(['repdb: upsert failed']);
  });
});

describe('pinned commit', () => {
  it('is the commit of the committed overlay', () => {
    const overlay = JSON.parse(readFileSync(PTBR_FILE, 'utf8')) as { commit: string };
    expect(overlay.commit).toBe(REPDB_COMMIT);
  });
});
