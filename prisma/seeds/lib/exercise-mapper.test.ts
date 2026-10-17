import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { mapExercise } from './exercise-mapper';
import type { RawExercise } from './exercise-mapper';

describe('exercise mapper (section 8.3)', () => {
  it('maps the pt-BR taxonomy of the full translation', () => {
    const result = mapExercise({
      id: '3_4_Sit-Up',
      name: 'Abdominal 3/4',
      force: 'pull',
      level: 'iniciante',
      mechanic: 'composto',
      equipment: 'peso-do-corpo',
      primaryMuscles: ['abdominais'],
      secondaryMuscles: [],
      instructions: ['Deite-se no chão.'],
      category: 'forca',
    });
    expect(result.error).toBeUndefined();
    expect(result.unmapped).toEqual([]);
    expect(result.exercise).toMatchObject({
      source: 'exercicios-bd-ptbr',
      sourceId: '3_4_Sit-Up',
      category: 'STRENGTH',
      level: 'BEGINNER',
      force: 'PULL',
      mechanic: 'COMPOUND',
      equipment: 'BODY_ONLY',
      primaryMuscles: ['ABDOMINALS'],
    });
  });

  it('maps the English taxonomy of the partial translation', () => {
    const result = mapExercise({
      id: 'x',
      name: 'X',
      level: 'expert',
      equipment: 'e-z curl bar',
      category: 'olympic weightlifting',
      primaryMuscles: ['lower back', 'middle back'],
    });
    expect(result.exercise).toMatchObject({
      level: 'EXPERT',
      equipment: 'E_Z_CURL_BAR',
      category: 'OLYMPIC_WEIGHTLIFTING',
      primaryMuscles: ['LOWER_BACK', 'MIDDLE_BACK'],
    });
  });

  it('reports unmapped values and maps them to OTHER or null without a crash', () => {
    const result = mapExercise({
      id: 'y',
      name: 'Y',
      equipment: 'trenó',
      category: 'dança',
      level: '',
      force: '',
      mechanic: '',
      primaryMuscles: ['cauda'],
    });
    expect(result.exercise).toMatchObject({
      equipment: 'OTHER',
      category: null,
      level: null,
      force: null,
      mechanic: null,
      primaryMuscles: [],
    });
    expect(result.unmapped).toEqual(['category=dança', 'equipment=trenó', 'primaryMuscles=cauda']);
  });

  it('rejects a row without id or name', () => {
    expect(mapExercise({ name: 'No id' }).error).toBe('missing id');
    expect(mapExercise({ id: 'no-name' }).error).toBe('missing name');
  });

  it('maps every row of the sample file without unmapped values', () => {
    const rows = JSON.parse(
      readFileSync(path.join(__dirname, '..', 'exercises.sample.json'), 'utf8'),
    ) as RawExercise[];
    expect(rows).toHaveLength(20);
    for (const row of rows) {
      const result = mapExercise(row);
      expect(result.error).toBeUndefined();
      expect(result.unmapped).toEqual([]);
    }
  });
});
