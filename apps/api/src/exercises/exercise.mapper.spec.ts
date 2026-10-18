import { Exercise as ExerciseDto, SaveExerciseRequest } from '@personallife/contracts';
import { describe, expect, it } from 'vitest';
import { Prisma } from '../generated/prisma/client';
import type { Exercise } from '../generated/prisma/client';
import {
  optionalExerciseFields,
  savedExerciseFields,
  toExerciseDto,
  toSheetExerciseDto,
} from './exercise.mapper';

const NOW = new Date('2026-10-18T10:00:00.000Z');

const row: Exercise = {
  id: '6f1c2e3a-5b7d-4c8e-9f0a-1b2c3d4e5f61',
  tenantId: null,
  name: 'Remada unilateral com halter',
  category: 'STRENGTH',
  level: 'BEGINNER',
  force: 'DYNAMIC',
  mechanic: 'COMPOUND',
  equipment: 'DUMBBELL',
  primaryMuscles: ['LATS'],
  secondaryMuscles: ['BICEPS'],
  instructions: ['Apoie o joelho no banco.'],
  mediaUrl: null,
  nameEn: 'One-arm dumbbell row',
  description: 'Exercício unilateral de costas.',
  tips: ['Mantenha as costas retas.'],
  tags: ['knee_safe'],
  met: new Prisma.Decimal('3.50'),
  isUnilateral: true,
  bodyPart: 'BACK',
  source: 'repdb-free',
  sourceId: 'one-arm-dumbbell-row',
  active: true,
  createdAt: NOW,
  updatedAt: NOW,
};

describe('exercise mapper (patch 1 fields)', () => {
  it('maps the RepDB fields and converts the MET decimal to a number', () => {
    const dto = toExerciseDto(row);
    expect(dto).toMatchObject({
      nameEn: 'One-arm dumbbell row',
      description: 'Exercício unilateral de costas.',
      tips: ['Mantenha as costas retas.'],
      tags: ['knee_safe'],
      met: 3.5,
      isUnilateral: true,
      bodyPart: 'BACK',
      force: 'DYNAMIC',
    });
    expect(ExerciseDto.parse(dto)).toEqual(dto);
    expect(toExerciseDto({ ...row, met: null }).met).toBeNull();
  });

  it('gives the sheet item an empty media list (the media API slice fills it)', () => {
    expect(toSheetExerciseDto(row)).toEqual({
      id: row.id,
      name: row.name,
      equipment: 'DUMBBELL',
      primaryMuscles: ['LATS'],
      instructions: ['Apoie o joelho no banco.'],
      mediaUrl: null,
      media: [],
    });
  });

  it('writes only the optional fields that the request sends', () => {
    expect(optionalExerciseFields(SaveExerciseRequest.parse({ name: 'Remada' }))).toEqual({});
    expect(
      optionalExerciseFields(
        SaveExerciseRequest.parse({ name: 'Remada', tips: [], tags: ['a'], isUnilateral: false }),
      ),
    ).toEqual({ tips: [], tags: ['a'], isUnilateral: false });
  });

  it('writes the description only when the request sends it, and stores an empty text as null', () => {
    const save = (body: object) =>
      optionalExerciseFields(SaveExerciseRequest.parse({ name: 'Remada', ...body }));
    expect(save({ description: ' Costas. ' })).toEqual({ description: 'Costas.' });
    expect(save({ description: null })).toEqual({ description: null });
    expect(save({ description: '   ' })).toEqual({ description: null });
    expect(toExerciseDto({ ...row, description: null }).description).toBeNull();
  });

  it('writes the body part only when the request sends it; null clears it (patch 2)', () => {
    const save = (body: object) =>
      optionalExerciseFields(SaveExerciseRequest.parse({ name: 'Remada', ...body }));
    expect(save({})).not.toHaveProperty('bodyPart');
    expect(save({ bodyPart: 'BACK' })).toEqual({ bodyPart: 'BACK' });
    expect(save({ bodyPart: null })).toEqual({ bodyPart: null });
    expect(SaveExerciseRequest.safeParse({ name: 'Remada', bodyPart: 'NECK' }).success).toBe(false);
  });
});

describe('savedExerciseFields (finding R-A12)', () => {
  it('maps the absent optional enums to null and leaves out the fields that the request does not send', () => {
    const fields = savedExerciseFields(SaveExerciseRequest.parse({ name: 'Remada' }));
    expect(fields).toMatchObject({
      name: 'Remada',
      category: null,
      level: null,
      force: null,
      mechanic: null,
      equipment: null,
      mediaUrl: null,
    });
    expect(fields).not.toHaveProperty('active');
    expect(fields).not.toHaveProperty('description');
  });
});
