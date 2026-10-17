import { describe, expect, it, vi } from 'vitest';
import { memoryStorage } from './persisted.ts';
import { createWorkoutSessionStore, type LoggedSet } from './workoutSessionStore.ts';

const set = (id: string, setNumber: number, sheetExerciseId = 'row1'): LoggedSet => ({
  id,
  sheetExerciseId,
  exerciseId: 'ex1',
  setNumber,
  reps: 10,
  load: 20,
  loggedAt: 100 + setNumber,
});

describe('workoutSessionStore (RN21, RN22)', () => {
  it('starts a session and marks sets as done in order', () => {
    const store = createWorkoutSessionStore();
    store
      .getState()
      .start({ sessionId: 's1', sheetId: 'sh1', workoutId: 'w1', mode: 'SELF_GUIDED' });
    expect(store.getState().isOpenFor('sh1')).toBe(true);
    expect(store.getState().isOpenFor('other')).toBe(false);
    store.getState().addSet(set('b', 2));
    store.getState().addSet(set('a', 1));
    store.getState().addSet(set('c', 1, 'row2'));
    expect(
      store
        .getState()
        .setsFor('row1')
        .map((s) => s.id),
    ).toEqual(['a', 'b']);
    expect(store.getState().setsFor('row2')).toHaveLength(1);
    expect(store.getState().hasSet('a')).toBe(true);
  });

  it('ignores a repeated set id (idempotent, never overwrites)', () => {
    const store = createWorkoutSessionStore();
    store
      .getState()
      .start({ sessionId: 's1', sheetId: 'sh1', workoutId: 'w1', mode: 'SELF_GUIDED' });
    store.getState().addSet(set('a', 1));
    store.getState().addSet({ ...set('a', 1), reps: 99 });
    expect(store.getState().sets).toHaveLength(1);
    expect(store.getState().sets[0]?.reps).toBe(10);
  });

  it('keeps the manual workout choice until a session starts', () => {
    const store = createWorkoutSessionStore();
    store.getState().selectWorkout('w2');
    expect(store.getState().selectedWorkoutId).toBe('w2');
    store
      .getState()
      .start({ sessionId: 's1', sheetId: 'sh1', workoutId: 'w2', mode: 'SELF_GUIDED' });
    expect(store.getState().selectedWorkoutId).toBeNull();
  });

  it('resumes the persisted session on a new store with the same storage', async () => {
    const storage = memoryStorage();
    const first = createWorkoutSessionStore(storage, 'test:resume');
    first.getState().start({
      sessionId: 's1',
      sheetId: 'sh1',
      workoutId: 'w1',
      mode: 'SELF_GUIDED',
      startedAt: 5,
    });
    first.getState().addSet(set('a', 1));
    first.getState().setRestUntil(999);
    const second = createWorkoutSessionStore(storage, 'test:resume');
    await vi.waitFor(() => expect(second.persist.hasHydrated()).toBe(true));
    expect(second.getState().sessionId).toBe('s1');
    expect(second.getState().startedAt).toBe(5);
    expect(second.getState().sets).toHaveLength(1);
    expect(second.getState().restUntil).toBe(999);
    expect(second.getState().isOpenFor('sh1')).toBe(true);
  });

  it('finish clears the session, the sets, and the rest timer', () => {
    const store = createWorkoutSessionStore();
    store
      .getState()
      .start({ sessionId: 's1', sheetId: 'sh1', workoutId: 'w1', mode: 'SELF_GUIDED' });
    store.getState().addSet(set('a', 1));
    store.getState().setRestUntil(50);
    store.getState().finish();
    expect(store.getState()).toMatchObject({
      sessionId: null,
      sets: [],
      restUntil: null,
      sheetId: null,
    });
  });
});
