import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { REPDB_EXERCISES_URL, REPDB_SOURCE } from '@personallife/contracts';
import type { RepdbTranslation } from '@personallife/contracts';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { PrismaClient } from '../generated/prisma/client';
import {
  DEFAULT_PTBR_FILE,
  MAX_IMPORT_BYTES,
  importExerciseRows,
  loadExerciseRows,
  loadExerciseTranslations,
} from './exercise-import';

const SAMPLE = path.resolve(
  __dirname,
  '..',
  '..',
  '..',
  '..',
  'prisma',
  'seeds',
  'exercises.sample.json',
);
const logger = { warn: vi.fn() };

describe('loadExerciseRows (RepDB, section 8.3)', () => {
  let dir: string;
  beforeEach(() => {
    dir = mkdtempSync(path.join(os.tmpdir(), 'admin-import-'));
  });
  afterEach(() => rmSync(dir, { recursive: true, force: true }));

  it('reads the local RepDB file and never downloads', async () => {
    const fetchImpl = vi.fn<typeof fetch>();
    const rows = await loadExerciseRows({ file: SAMPLE, url: REPDB_EXERCISES_URL }, fetchImpl);
    expect(rows).toHaveLength(6);
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it('downloads the URL when no file is set', async () => {
    const fetchImpl = vi
      .fn<typeof fetch>()
      .mockResolvedValue(new Response(readFileSync(SAMPLE, 'utf8')));
    const rows = await loadExerciseRows({ url: REPDB_EXERCISES_URL }, fetchImpl);
    expect(fetchImpl).toHaveBeenCalledWith(REPDB_EXERCISES_URL);
    expect(rows.map((row) => row.id)).toContain('butterfly-stretch');
  });

  it('throws with the HTTP status of a failed download', async () => {
    const fetchImpl = vi.fn<typeof fetch>().mockResolvedValue(new Response('', { status: 503 }));
    await expect(loadExerciseRows({ url: REPDB_EXERCISES_URL }, fetchImpl)).rejects.toThrow(
      /HTTP 503/,
    );
  });

  it('refuses a download that declares a size above the limit', async () => {
    const fetchImpl = vi
      .fn<typeof fetch>()
      .mockResolvedValue(
        new Response('{}', { headers: { 'content-length': String(MAX_IMPORT_BYTES + 1) } }),
      );
    await expect(loadExerciseRows({ url: REPDB_EXERCISES_URL }, fetchImpl)).rejects.toThrow(
      /too large/,
    );
  });

  it('refuses a file of the previous CC0 base (a JSON array)', async () => {
    const file = path.join(dir, 'old.json');
    writeFileSync(file, '[{"id":"3_4_Sit-Up","name":"Abdominal 3/4"}]');
    await expect(loadExerciseRows({ file, url: REPDB_EXERCISES_URL })).rejects.toThrow(
      /JSON object/,
    );
  });
});

describe('loadExerciseTranslations', () => {
  it('reads the committed overlay by default', async () => {
    expect(existsSync(DEFAULT_PTBR_FILE)).toBe(true);
    const translations = await loadExerciseTranslations();
    expect(Object.keys(translations)).toHaveLength(643);
  });

  it('refuses a file without the overlay shape', async () => {
    const dir = mkdtempSync(path.join(os.tmpdir(), 'admin-ptbr-'));
    try {
      const file = path.join(dir, 'ptbr.json');
      writeFileSync(file, JSON.stringify({ source: 'repdb-free', exercises: [] }));
      await expect(loadExerciseTranslations(file)).rejects.toThrow(/not valid/);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});

describe('importExerciseRows', () => {
  const translations: Record<string, RepdbTranslation> = {
    a: {
      name: 'Exercício A',
      description: 'Descrição A',
      instructions: ['Passo 1'],
      tips: ['Dica'],
    },
  };

  it('upserts the pt-BR row by (source, sourceId) and counts a rejected row', async () => {
    const upsert = vi.fn().mockResolvedValue({});
    const db = { exercise: { upsert } } as unknown as Pick<PrismaClient, 'exercise'>;
    const report = await importExerciseRows(
      db,
      [
        { id: 'a', name_en: 'A', equipment: 'cable', body_part: 'upper_arms' },
        { id: 'b' },
        { id: 'c', name_en: 'C' },
      ],
      translations,
      logger,
    );
    expect(report).toEqual({
      total: 3,
      imported: 2,
      rejected: 1,
      unmappedValues: { 'translation=missing': 1 },
    });
    expect(upsert.mock.calls[0]![0]).toMatchObject({
      where: { source_sourceId: { source: REPDB_SOURCE, sourceId: 'a' } },
      create: {
        tenantId: null,
        name: 'Exercício A',
        nameEn: 'A',
        equipment: 'CABLE',
        bodyPart: 'UPPER_ARMS',
      },
      update: {
        name: 'Exercício A',
        bodyPart: 'UPPER_ARMS',
        description: 'Descrição A',
        instructions: ['Passo 1'],
        tips: ['Dica'],
      },
    });
    expect(upsert.mock.calls[0]![0].update).not.toHaveProperty('active');
    // A row without body_part writes null, so a new import clears an old value (patch 2).
    expect(upsert.mock.calls[1]![0].update).toMatchObject({ bodyPart: null });
  });

  it('stops on a database error inside a transaction', async () => {
    const upsert = vi.fn().mockRejectedValue(new Error('db down'));
    const db = { exercise: { upsert } } as unknown as Pick<PrismaClient, 'exercise'>;
    await expect(
      importExerciseRows(db, [{ id: 'a', name_en: 'A' }], translations, logger, {
        stopOnDatabaseError: true,
      }),
    ).rejects.toThrow('db down');
  });

  it('counts a database error and continues outside a transaction', async () => {
    const upsert = vi.fn().mockRejectedValueOnce(new Error('db down')).mockResolvedValue({});
    const db = { exercise: { upsert } } as unknown as Pick<PrismaClient, 'exercise'>;
    const report = await importExerciseRows(
      db,
      [
        { id: 'a', name_en: 'A' },
        { id: 'c', name_en: 'C' },
      ],
      translations,
      logger,
    );
    expect(report).toMatchObject({ imported: 1, rejected: 1 });
  });
});
