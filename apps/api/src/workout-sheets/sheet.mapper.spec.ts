import { Sheet, SheetSummary, SheetWithExercises } from '@personallife/contracts';
import { describe, expect, it } from 'vitest';
import type { Exercise } from '../generated/prisma/client';
import {
  exerciseIdsOf,
  toSheetDto,
  toSheetSummaryDto,
  toSheetWithExercisesDto,
} from './sheet.mapper';
import type { SheetRow } from './sheet.mapper';

const T = '6f1c2e3a-5b7d-4c8e-9f0a-1b2c3d4e5f61';
const EX1 = '6f1c2e3a-5b7d-4c8e-9f0a-1b2c3d4e5f71';
const EX2 = '6f1c2e3a-5b7d-4c8e-9f0a-1b2c3d4e5f72';
const now = new Date('2026-10-17T12:00:00.000Z');

const row: SheetRow = {
  id: '6f1c2e3a-5b7d-4c8e-9f0a-1b2c3d4e5f01',
  tenantId: T,
  clientId: '6f1c2e3a-5b7d-4c8e-9f0a-1b2c3d4e5f02',
  trainerId: '6f1c2e3a-5b7d-4c8e-9f0a-1b2c3d4e5f03',
  name: 'Hipertrofia',
  goal: null,
  status: 'DRAFT',
  activatedAt: null,
  archivedAt: null,
  validUntil: new Date('2026-12-31T00:00:00.000Z'),
  copiedFromId: null,
  version: 1,
  createdAt: now,
  updatedAt: now,
  workouts: [
    {
      id: '6f1c2e3a-5b7d-4c8e-9f0a-1b2c3d4e5f11',
      tenantId: T,
      sheetId: '6f1c2e3a-5b7d-4c8e-9f0a-1b2c3d4e5f01',
      name: 'Treino B',
      order: 1,
      items: [],
    },
    {
      id: '6f1c2e3a-5b7d-4c8e-9f0a-1b2c3d4e5f12',
      tenantId: T,
      sheetId: '6f1c2e3a-5b7d-4c8e-9f0a-1b2c3d4e5f01',
      name: 'Treino A',
      order: 0,
      items: [
        {
          id: '6f1c2e3a-5b7d-4c8e-9f0a-1b2c3d4e5f22',
          tenantId: T,
          workoutId: '6f1c2e3a-5b7d-4c8e-9f0a-1b2c3d4e5f12',
          exerciseId: EX2,
          order: 1,
          sets: 3,
          reps: '10',
          load: null,
          restSeconds: null,
          notes: null,
        },
        {
          id: '6f1c2e3a-5b7d-4c8e-9f0a-1b2c3d4e5f21',
          tenantId: T,
          workoutId: '6f1c2e3a-5b7d-4c8e-9f0a-1b2c3d4e5f12',
          exerciseId: EX1,
          order: 0,
          sets: 4,
          reps: '8-12',
          load: '20kg',
          restSeconds: 60,
          notes: 'lento',
        },
      ],
    },
  ],
};

describe('sheet mapper', () => {
  it('produces a valid Sheet contract with workouts and items sorted by order', () => {
    const dto = toSheetDto(row);
    expect(Sheet.safeParse(dto).success).toBe(true);
    expect(dto.validUntil).toBe('2026-12-31');
    expect(dto.workouts.map((w) => w.name)).toEqual(['Treino A', 'Treino B']);
    expect(dto.workouts[0]!.items.map((i) => i.exerciseId)).toEqual([EX1, EX2]);
    expect(dto.workouts[0]!.items[0]).toEqual({
      id: '6f1c2e3a-5b7d-4c8e-9f0a-1b2c3d4e5f21',
      exerciseId: EX1,
      order: 0,
      sets: 4,
      reps: '8-12',
      load: '20kg',
      restSeconds: 60,
      notes: 'lento',
    });
  });

  it('produces a valid SheetSummary with the workout count', () => {
    const { workouts: _w, ...plain } = row;
    const dto = toSheetSummaryDto({ ...plain, _count: { workouts: 2 } });
    expect(SheetSummary.safeParse(dto).success).toBe(true);
    expect(dto.workoutCount).toBe(2);
  });

  it('lists the unique exercise ids and builds the SheetWithExercises contract', () => {
    expect(exerciseIdsOf(row).sort()).toEqual([EX1, EX2].sort());
    const exercise = {
      id: EX1,
      tenantId: null,
      name: 'Supino',
      category: 'STRENGTH',
      level: null,
      force: null,
      mechanic: null,
      equipment: 'BARBELL',
      primaryMuscles: ['CHEST'],
      secondaryMuscles: [],
      instructions: ['Deite'],
      mediaUrl: null,
      nameEn: null,
      description: null,
      tips: [],
      tags: [],
      met: null,
      isUnilateral: false,
      bodyPart: null,
      source: null,
      sourceId: null,
      active: true,
      createdAt: now,
      updatedAt: now,
    } satisfies Exercise;
    const dto = toSheetWithExercisesDto(row, [exercise]);
    expect(SheetWithExercises.safeParse(dto).success).toBe(true);
    expect(dto.exercises).toEqual([
      {
        id: EX1,
        name: 'Supino',
        equipment: 'BARBELL',
        primaryMuscles: ['CHEST'],
        instructions: ['Deite'],
        mediaUrl: null,
        media: [],
      },
    ]);
  });
});
