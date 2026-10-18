import { describe, expect, it } from 'vitest';
import type { SheetWithExercises } from '@personallife/contracts';
import {
  builderReducer,
  emptyBuilder,
  fromSheet,
  nextWorkoutName,
  sameContent,
  toRequest,
  validateBuilder,
  type BuilderState,
} from './builder.ts';

const EX = '6f1c2e3a-5b7d-4c8e-9f0a-1b2c3d4e5f71';
const EX2 = '6f1c2e3a-5b7d-4c8e-9f0a-1b2c3d4e5f72';

function withTwoWorkouts(): BuilderState {
  let s = emptyBuilder();
  s = builderReducer(s, { type: 'setHeader', field: 'name', value: 'Hipertrofia' });
  s = builderReducer(s, { type: 'addWorkout', id: 'w-a' });
  s = builderReducer(s, { type: 'addWorkout', id: 'w-b' });
  s = builderReducer(s, {
    type: 'addItem',
    workoutIndex: 0,
    exercise: { id: EX, name: 'Supino' },
    id: 'i-1',
  });
  s = builderReducer(s, {
    type: 'addItem',
    workoutIndex: 0,
    exercise: { id: EX2, name: 'Remada' },
    id: 'i-2',
  });
  return s;
}

describe('builder reducer', () => {
  it('adds workouts with sequential names and selects the new tab', () => {
    const s = withTwoWorkouts();
    expect(s.workouts.map((w) => w.name)).toEqual(['Treino A', 'Treino B']);
    expect(s.activeWorkout).toBe(1);
    expect(nextWorkoutName(2)).toBe('Treino C');
  });

  it('renames, moves, and removes workouts and keeps the active tab in range', () => {
    let s = withTwoWorkouts();
    s = builderReducer(s, { type: 'renameWorkout', index: 1, name: 'Pernas' });
    expect(s.workouts[1]!.name).toBe('Pernas');
    s = builderReducer(s, { type: 'moveWorkout', index: 1, direction: -1 });
    expect(s.workouts.map((w) => w.id)).toEqual(['w-b', 'w-a']);
    expect(s.activeWorkout).toBe(0);
    expect(builderReducer(s, { type: 'moveWorkout', index: 0, direction: -1 })).toBe(s);
    s = builderReducer(s, { type: 'selectWorkout', index: 1 });
    s = builderReducer(s, { type: 'removeWorkout', index: 1 });
    expect(s.workouts.map((w) => w.id)).toEqual(['w-b']);
    expect(s.activeWorkout).toBe(0);
    expect(builderReducer(s, { type: 'removeWorkout', index: 5 })).toBe(s);
  });

  it('adds items with defaults, updates, moves, and removes them', () => {
    let s = withTwoWorkouts();
    expect(s.workouts[0]!.items[0]).toMatchObject({
      sets: 3,
      reps: '10',
      restSeconds: '60',
      load: '',
    });
    s = builderReducer(s, {
      type: 'updateItem',
      workoutIndex: 0,
      itemIndex: 0,
      patch: { sets: 5, load: '40kg' },
    });
    expect(s.workouts[0]!.items[0]).toMatchObject({ sets: 5, load: '40kg', exerciseId: EX });
    s = builderReducer(s, { type: 'moveItem', workoutIndex: 0, itemIndex: 1, direction: -1 });
    expect(s.workouts[0]!.items.map((i) => i.id)).toEqual(['i-2', 'i-1']);
    expect(
      builderReducer(s, { type: 'moveItem', workoutIndex: 0, itemIndex: 1, direction: 1 }),
    ).toBe(s);
    s = builderReducer(s, { type: 'removeItem', workoutIndex: 0, itemIndex: 0 });
    expect(s.workouts[0]!.items.map((i) => i.id)).toEqual(['i-1']);
    expect(
      builderReducer(s, { type: 'addItem', workoutIndex: 9, exercise: { id: EX, name: 'x' } }),
    ).toBe(s);
  });

  it('toRequest normalizes the orders to the list positions and drops empty optionals', () => {
    let s = withTwoWorkouts();
    s = builderReducer(s, { type: 'moveWorkout', index: 1, direction: -1 });
    s = builderReducer(s, {
      type: 'updateItem',
      workoutIndex: 1,
      itemIndex: 0,
      patch: { restSeconds: '', notes: ' ' },
    });
    const body = toRequest(s);
    expect(body.workouts.map((w) => [w.id, w.order])).toEqual([
      ['w-b', 0],
      ['w-a', 1],
    ]);
    expect(body.workouts[1]!.items.map((i) => [i.id, i.order])).toEqual([
      ['i-1', 0],
      ['i-2', 1],
    ]);
    expect(body.workouts[1]!.items[0]).toEqual({
      id: 'i-1',
      exerciseId: EX,
      order: 0,
      sets: 3,
      reps: '10',
    });
    expect(body.workouts[1]!.items[1]!.restSeconds).toBe(60);
    expect(body.goal).toBeUndefined();
    expect(body.validUntil).toBeUndefined();
  });

  it('validates the name, the workout names, the reps, and the sets', () => {
    let s = withTwoWorkouts();
    expect(validateBuilder(s)).toEqual([]);
    s = builderReducer(s, { type: 'setHeader', field: 'name', value: 'H' });
    s = builderReducer(s, { type: 'renameWorkout', index: 1, name: ' ' });
    s = builderReducer(s, {
      type: 'updateItem',
      workoutIndex: 0,
      itemIndex: 0,
      patch: { reps: '', sets: 0 },
    });
    expect(validateBuilder(s)).toEqual([
      'Informe um nome com pelo menos 2 letras.',
      'Informe o nome de cada treino.',
      'Informe as repetições de cada exercício.',
      'As séries devem ser entre 1 e 20.',
    ]);
  });

  it('fromSheet resolves the exercise names and sorts by order; sameContent ignores the tab', () => {
    const sheet: SheetWithExercises = {
      id: '6f1c2e3a-5b7d-4c8e-9f0a-1b2c3d4e5f01',
      clientId: '6f1c2e3a-5b7d-4c8e-9f0a-1b2c3d4e5f02',
      trainerId: '6f1c2e3a-5b7d-4c8e-9f0a-1b2c3d4e5f03',
      name: 'Base',
      goal: 'Força',
      status: 'DRAFT',
      activatedAt: null,
      archivedAt: null,
      validUntil: '2026-12-31',
      copiedFromId: null,
      version: 3,
      createdAt: '2026-10-17T12:00:00.000Z',
      updatedAt: '2026-10-17T12:00:00.000Z',
      workouts: [
        { id: 'w-b', name: 'B', order: 1, items: [] },
        {
          id: 'w-a',
          name: 'A',
          order: 0,
          items: [
            {
              id: 'i-2',
              exerciseId: EX2,
              order: 1,
              sets: 3,
              reps: '10',
              load: null,
              restSeconds: null,
              notes: null,
            },
            {
              id: 'i-1',
              exerciseId: EX,
              order: 0,
              sets: 4,
              reps: '8',
              load: '20kg',
              restSeconds: 90,
              notes: 'ok',
            },
          ],
        },
      ],
      exercises: [
        {
          id: EX,
          name: 'Supino',
          equipment: null,
          primaryMuscles: [],
          instructions: [],
          mediaUrl: null,
          media: [],
        },
      ],
    };
    const s = fromSheet(sheet);
    expect(s).toMatchObject({ name: 'Base', goal: 'Força', validUntil: '2026-12-31' });
    expect(s.workouts.map((w) => w.id)).toEqual(['w-a', 'w-b']);
    expect(s.workouts[0]!.items.map((i) => [i.id, i.exerciseName, i.restSeconds, i.load])).toEqual([
      ['i-1', 'Supino', '90', '20kg'],
      ['i-2', 'Exercício não encontrado.', '', ''],
    ]);
    expect(sameContent(s, { ...s, activeWorkout: 1 })).toBe(true);
    expect(sameContent(s, { ...s, name: 'Outra' })).toBe(false);
  });
});
