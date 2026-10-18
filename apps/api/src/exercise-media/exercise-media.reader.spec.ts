import { describe, expect, it, vi } from 'vitest';
import type { AppConfig } from '../config/app-config';
import type { ExerciseMedia as ExerciseMediaRow } from '../generated/prisma/client';
import type { TenantTx } from '../tenancy/prisma.service';
import { ExerciseMediaReader } from './exercise-media.reader';
import type { ExerciseMediaRepository } from './exercise-media.repository';

const TENANT = '00000000-0000-4000-8000-0000000000aa';
const EX1 = '00000000-0000-4000-8000-0000000000e1';
const EX2 = '00000000-0000-4000-8000-0000000000e2';
const EX3 = '00000000-0000-4000-8000-0000000000e3';

let counter = 0;
function youtube(exerciseId: string, tenantId: string | null): ExerciseMediaRow {
  counter += 1;
  return {
    id: `00000000-0000-4000-8000-${String(counter).padStart(12, '0')}`,
    tenantId,
    exerciseId,
    kind: 'YOUTUBE',
    status: 'READY',
    position: 0,
    rawKey: null,
    sha256: null,
    variants: null,
    bytes: 0,
    durationSec: null,
    youtubeId: 'dQw4w9WgXcQ',
    caption: null,
    source: null,
    license: null,
    sourceCommit: null,
    attribution: null,
    failReason: null,
    createdById: null,
    createdAt: new Date(),
    updatedAt: new Date(),
    processedAt: new Date(),
    deletedAt: null,
  };
}

describe('ExerciseMediaReader.resolvedByExercise', () => {
  it('loads the media of all the exercises in one query and resolves RN38 for each exercise', async () => {
    const tenantRow = youtube(EX1, TENANT);
    const platformOfEx1 = youtube(EX1, null);
    const platformOfEx2 = youtube(EX2, null);
    const repository = {
      readyOfExercises: vi.fn(async () => [tenantRow, platformOfEx1, platformOfEx2]),
    };
    const reader = new ExerciseMediaReader(
      repository as unknown as ExerciseMediaRepository,
      {
        MEDIA_ENABLED: true,
        mediaPublicBaseUrl: 'https://cdn.test/media',
      } as AppConfig,
    );
    const db = {} as TenantTx;

    const result = await reader.resolvedByExercise(db, [EX1, EX2, EX3, EX1]);

    expect(repository.readyOfExercises).toHaveBeenCalledTimes(1);
    expect(repository.readyOfExercises).toHaveBeenCalledWith(db, [EX1, EX2, EX3]);
    expect(result.get(EX1)?.map((item) => item.id)).toEqual([tenantRow.id]);
    expect(result.get(EX2)?.map((item) => item.id)).toEqual([platformOfEx2.id]);
    expect(result.has(EX3)).toBe(false);
  });

  it('patch 2: with MEDIA_ENABLED=false gives no media and runs no query', async () => {
    const repository = { readyOfExercises: vi.fn(async () => [youtube(EX1, null)]) };
    const reader = new ExerciseMediaReader(
      repository as unknown as ExerciseMediaRepository,
      {
        MEDIA_ENABLED: false,
        mediaPublicBaseUrl: 'https://cdn.test/media',
      } as AppConfig,
    );

    const result = await reader.resolvedByExercise({} as TenantTx, [EX1, EX2]);

    expect(result.size).toBe(0);
    expect(repository.readyOfExercises).not.toHaveBeenCalled();
  });
});
