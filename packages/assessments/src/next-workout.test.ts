import { describe, expect, it } from 'vitest';
import fc from 'fast-check';
import { nextWorkout } from './next-workout.js';

const abc = [
  { id: 'a', order: 0 },
  { id: 'b', order: 1 },
  { id: 'c', order: 2 },
];

describe('nextWorkout (RN21)', () => {
  it('returns the first workout when nothing was finished', () => {
    expect(nextWorkout(abc, null)).toBe('a');
  });

  it('returns the workout after the last finished one', () => {
    expect(nextWorkout(abc, 'a')).toBe('b');
    expect(nextWorkout(abc, 'b')).toBe('c');
  });

  it('wraps around after the last workout', () => {
    expect(nextWorkout(abc, 'c')).toBe('a');
  });

  it('returns null without workouts', () => {
    expect(nextWorkout([], null)).toBeNull();
    expect(nextWorkout([], 'a')).toBeNull();
  });

  it('returns the first workout when the last finished one is not in the sheet', () => {
    expect(nextWorkout(abc, 'zzz')).toBe('a');
  });

  it('uses the order field, not the array position', () => {
    const shuffled = [abc[2]!, abc[0]!, abc[1]!];
    expect(nextWorkout(shuffled, null)).toBe('a');
    expect(nextWorkout(shuffled, 'c')).toBe('a');
    expect(nextWorkout(shuffled, 'a')).toBe('b');
  });

  it('returns the same workout when the sheet has only one', () => {
    expect(nextWorkout([{ id: 'only', order: 7 }], 'only')).toBe('only');
  });

  it('always returns an id from the list', () => {
    const workouts = fc.uniqueArray(
      fc.record({ id: fc.uuid(), order: fc.integer({ min: 0, max: 50 }) }),
      { minLength: 1, maxLength: 10, selector: (w) => w.id },
    );
    fc.assert(
      fc.property(workouts, fc.option(fc.uuid(), { nil: null }), (list, last) => {
        const pick = last === null || Math.random() < 0.5 ? last : list[0]!.id;
        const result = nextWorkout(list, pick);
        expect(list.map((w) => w.id)).toContain(result);
      }),
    );
  });

  it('visits every workout once in a full rotation', () => {
    const workouts = fc.uniqueArray(
      fc.record({ id: fc.uuid(), order: fc.integer({ min: 0, max: 1000 }) }),
      { minLength: 1, maxLength: 10, selector: (w) => w.id },
    );
    fc.assert(
      fc.property(workouts, (list) => {
        const seen = new Set<string>();
        let current: string | null = null;
        for (let i = 0; i < list.length; i += 1) {
          current = nextWorkout(list, current);
          seen.add(current!);
        }
        expect(seen.size).toBe(list.length);
      }),
    );
  });
});
