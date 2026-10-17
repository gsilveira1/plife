import type { WorkoutInput } from '@personallife/contracts';
import { describe, expect, it } from 'vitest';
import { ValidationError } from '../common/errors/domain-error';
import { normalizeWorkoutOrders } from './sheet-orders';

const EX = '11111111-1111-4111-8111-111111111111';
const item = (order: number, id?: string): WorkoutInput['items'][number] => ({
  ...(id ? { id } : {}),
  exerciseId: EX,
  order,
  sets: 3,
  reps: '10',
});

describe('normalizeWorkoutOrders (RN10)', () => {
  it('sorts by the given order and renumbers workouts and items to 0..n-1', () => {
    const out = normalizeWorkoutOrders([
      { name: 'B', order: 10, items: [item(7), item(3)] },
      { name: 'A', order: 2, items: [item(5)] },
    ]);
    expect(out.map((w) => [w.name, w.order])).toEqual([
      ['A', 0],
      ['B', 1],
    ]);
    expect(out[1]!.items.map((i) => i.order)).toEqual([0, 1]);
  });

  it('keeps the ids of the workouts and items', () => {
    const out = normalizeWorkoutOrders([
      {
        id: '22222222-2222-4222-8222-222222222222',
        name: 'A',
        order: 0,
        items: [item(0, '33333333-3333-4333-8333-333333333333')],
      },
    ]);
    expect(out[0]!.id).toBe('22222222-2222-4222-8222-222222222222');
    expect(out[0]!.items[0]!.id).toBe('33333333-3333-4333-8333-333333333333');
  });

  it('refuses a duplicated workout order', () => {
    expect(() =>
      normalizeWorkoutOrders([
        { name: 'A', order: 0, items: [] },
        { name: 'B', order: 0, items: [] },
      ]),
    ).toThrow(ValidationError);
  });

  it('refuses a duplicated item order inside one workout and names the path', () => {
    try {
      normalizeWorkoutOrders([{ name: 'A', order: 0, items: [item(1), item(1)] }]);
      expect.unreachable();
    } catch (error) {
      expect(error).toBeInstanceOf(ValidationError);
      expect((error as ValidationError).extensions['errors']).toEqual([
        { path: 'workouts[0].items', message: 'Duplicated order' },
      ]);
    }
  });

  it('allows the same item order in two different workouts', () => {
    const out = normalizeWorkoutOrders([
      { name: 'A', order: 0, items: [item(0)] },
      { name: 'B', order: 1, items: [item(0)] },
    ]);
    expect(out).toHaveLength(2);
  });

  it('refuses a duplicated workout id or item id', () => {
    const id = '22222222-2222-4222-8222-222222222222';
    expect(() =>
      normalizeWorkoutOrders([
        { id, name: 'A', order: 0, items: [] },
        { id, name: 'B', order: 1, items: [] },
      ]),
    ).toThrow(ValidationError);
    expect(() =>
      normalizeWorkoutOrders([
        { name: 'A', order: 0, items: [item(0, id)] },
        { name: 'B', order: 1, items: [item(0, id)] },
      ]),
    ).toThrow(ValidationError);
  });

  it('accepts an empty list', () => {
    expect(normalizeWorkoutOrders([])).toEqual([]);
  });
});
