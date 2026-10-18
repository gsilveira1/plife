import { describe, expect, it, vi } from 'vitest';
import { createDexieStorage, PersonalLifeDb } from '../offline/db.ts';
import { createAnamnesisDraftStore } from './anamnesisDraftStore.ts';
import { createWorkoutSessionStore } from './workoutSessionStore.ts';

describe('workoutSessionStore', () => {
  it('starts, appends sets without overwrite, and finishes', () => {
    const store = createWorkoutSessionStore();
    store.getState().bindOwner('token-a');
    store.getState().start({
      sessionId: 's1',
      sheetId: 'sh1',
      workoutId: 'w1',
      mode: 'SELF_GUIDED',
      startedAt: 10,
    });
    store.getState().addSet({
      id: 'set1',
      sheetExerciseId: 'e1',
      exerciseId: 'ex1',
      setNumber: 1,
      reps: 10,
      load: 20,
      loggedAt: 11,
    });
    store.getState().addSet({
      id: 'set1',
      sheetExerciseId: 'e1',
      exerciseId: 'ex1',
      setNumber: 1,
      reps: 99,
      load: 99,
      loggedAt: 12,
    });
    expect(store.getState().sets).toHaveLength(1);
    expect(store.getState().sets[0]?.reps).toBe(10);
    store.getState().finish();
    expect(store.getState().sessionId).toBeNull();
  });

  it('persists to IndexedDB through the Dexie storage adapter', async () => {
    const db = new PersonalLifeDb('persist-workout');
    const storage = createDexieStorage(() => db);
    const store = createWorkoutSessionStore(storage, 'test:workout');
    await vi.waitFor(() => expect(store.persist.hasHydrated()).toBe(true));
    store.getState().bindOwner('token-a');
    store.getState().start({
      sessionId: 's1',
      sheetId: 'sh1',
      workoutId: 'w1',
      mode: 'IN_PERSON',
      startedAt: 10,
    });
    await vi.waitFor(async () =>
      expect(await storage.getItem('test:workout')).toContain('"sessionId":"s1"'),
    );
    const again = createWorkoutSessionStore(storage, 'test:workout');
    again.getState().bindOwner('token-a');
    await vi.waitFor(() => expect(again.getState().sessionId).toBe('s1'));
  });
});

describe('anamnesisDraftStore', () => {
  it('keeps answers for one link and clears when the link changes', () => {
    const store = createAnamnesisDraftStore();
    store.getState().begin('tok1', 1);
    store.getState().setAnswer('q1', 'sim');
    store.getState().begin('tok1', 1);
    expect(store.getState().answers.q1).toBe('sim');
    store.getState().begin('tok2', 1);
    expect(store.getState().answers).toEqual({});
  });

  it('persists the draft in IndexedDB', async () => {
    const db = new PersonalLifeDb('persist-anamnesis');
    const storage = createDexieStorage(() => db);
    const store = createAnamnesisDraftStore(storage, 'test:draft');
    await vi.waitFor(() => expect(store.persist.hasHydrated()).toBe(true));
    store.getState().begin('tok', 2);
    store.getState().setAnswer('q9', ['a', 'b']);
    await vi.waitFor(async () => expect(await storage.getItem('test:draft')).toContain('"q9"'));
  });
});
