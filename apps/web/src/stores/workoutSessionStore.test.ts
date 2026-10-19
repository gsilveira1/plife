import { afterEach, describe, expect, it, vi } from 'vitest';
import { memoryStorage } from './persisted.ts';
import {
  createWorkoutSessionStore,
  WORKOUT_SESSION_STORAGE_VERSION,
  type LoggedSet,
  type WorkoutSessionOptions,
} from './workoutSessionStore.ts';

const set = (id: string, setNumber: number, sheetExerciseId = 'row1'): LoggedSet => ({
  id,
  sheetExerciseId,
  exerciseId: 'ex1',
  setNumber,
  reps: 10,
  load: 20,
  loggedAt: 100 + setNumber,
});

/** A store that shows the workout of the link session `owner`. */
function storeOf(
  owner: string | null = 'token-a',
  storage = memoryStorage(),
  key = 'test:workout',
  options: WorkoutSessionOptions = {},
) {
  const store = createWorkoutSessionStore(storage, key, options);
  store.getState().bindOwner(owner);
  return store;
}

const startInput = (sessionId: string, sheetId = 'sh1') => ({
  sessionId,
  sheetId,
  workoutId: 'w1',
  mode: 'SELF_GUIDED' as const,
  startedAt: 5,
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe('workoutSessionStore (RN21, RN22)', () => {
  it('starts a session and marks sets as done in order', () => {
    const store = storeOf();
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
    const store = storeOf();
    store
      .getState()
      .start({ sessionId: 's1', sheetId: 'sh1', workoutId: 'w1', mode: 'SELF_GUIDED' });
    store.getState().addSet(set('a', 1));
    store.getState().addSet({ ...set('a', 1), reps: 99 });
    expect(store.getState().sets).toHaveLength(1);
    expect(store.getState().sets[0]?.reps).toBe(10);
  });

  it('keeps the manual workout choice until a session starts', () => {
    const store = storeOf();
    store.getState().selectWorkout('w2');
    expect(store.getState().selectedWorkoutId).toBe('w2');
    store
      .getState()
      .start({ sessionId: 's1', sheetId: 'sh1', workoutId: 'w2', mode: 'SELF_GUIDED' });
    expect(store.getState().selectedWorkoutId).toBeNull();
  });

  it('resumes the persisted session on a new store with the same storage', async () => {
    const storage = memoryStorage();
    const first = storeOf('token-a', storage, 'test:resume');
    first.getState().start({
      sessionId: 's1',
      sheetId: 'sh1',
      workoutId: 'w1',
      mode: 'SELF_GUIDED',
      startedAt: 5,
    });
    first.getState().addSet(set('a', 1));
    first.getState().setRestUntil(999);
    const second = storeOf('token-a', storage, 'test:resume');
    await vi.waitFor(() => expect(second.persist.hasHydrated()).toBe(true));
    expect(second.getState().sessionId).toBe('s1');
    expect(second.getState().startedAt).toBe(5);
    expect(second.getState().sets).toHaveLength(1);
    expect(second.getState().restUntil).toBe(999);
    expect(second.getState().isOpenFor('sh1')).toBe(true);
  });

  it('finish clears the session, the sets, and the rest timer', () => {
    const store = storeOf();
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

describe('workoutSessionStore on a shared device (follow-up 7)', () => {
  it('keeps one workout for each link session: B starts and ends without a change to A', () => {
    const store = storeOf('token-a');
    store.getState().start(startInput('session-a', 'sheet-a'));
    store.getState().addSet(set('a1', 1));
    store.getState().setRestUntil(900);

    store.getState().bindOwner('token-b');
    expect(store.getState()).toMatchObject({ sessionId: null, sheetId: null, sets: [] });
    expect(store.getState().restUntil).toBeNull();
    expect(store.getState().isOpenFor('sheet-a')).toBe(false);
    store.getState().start(startInput('session-b', 'sheet-b'));
    store.getState().addSet(set('b1', 1));
    store.getState().finish();

    store.getState().bindOwner('token-a');
    expect(store.getState()).toMatchObject({ sessionId: 'session-a', restUntil: 900 });
    expect(store.getState().sets.map((x) => x.id)).toEqual(['a1']);
    expect(Object.keys(store.getState().sessions)).toEqual(['token-a']);
  });

  it('keeps the manual workout choice of each link session', () => {
    const store = storeOf('token-a');
    store.getState().selectWorkout('w-a');
    store.getState().bindOwner('token-b');
    expect(store.getState().selectedWorkoutId).toBeNull();
    store.getState().selectWorkout('w-b');
    store.getState().bindOwner('token-a');
    expect(store.getState().selectedWorkoutId).toBe('w-a');
  });

  it('shows nothing without a link session and refuses a write', () => {
    const store = storeOf('token-a');
    store.getState().start(startInput('session-a'));
    store.getState().bindOwner(null);
    expect(store.getState()).toMatchObject({ sessionId: null, sets: [] });
    expect(() => store.getState().start(startInput('session-x'))).toThrow(/link session/);
    expect(() => store.getState().selectWorkout('w1')).toThrow(/link session/);
    expect(Object.keys(store.getState().sessions)).toEqual(['token-a']);
  });

  it('finish with an id removes that session also when its link session is not current', () => {
    const store = storeOf('token-a');
    store.getState().start(startInput('session-a'));
    store.getState().bindOwner('token-b');
    store.getState().selectWorkout('w-b');
    store.getState().bindOwner(null);
    store.getState().finish('session-a');
    expect(Object.keys(store.getState().sessions)).toEqual(['token-b']);
  });

  it('finish without a session removes only the workout choice of the current link session', () => {
    const store = storeOf('token-a');
    store.getState().selectWorkout('w-a');
    store.getState().bindOwner('token-b');
    store.getState().selectWorkout('w-b');
    store.getState().finish();
    expect(Object.keys(store.getState().sessions)).toEqual(['token-a']);
    expect(store.getState().selectedWorkoutId).toBeNull();
  });

  it('resumes after a reload only for the link session that made the workout', async () => {
    const storage = memoryStorage();
    const first = storeOf('token-a', storage);
    first.getState().start(startInput('session-a'));
    first.getState().addSet(set('a1', 1));

    const other = storeOf('token-b', storage);
    await vi.waitFor(() => expect(other.persist.hasHydrated()).toBe(true));
    expect(other.getState()).toMatchObject({ sessionId: null, sets: [] });

    const again = storeOf('token-a', storage);
    await vi.waitFor(() => expect(again.persist.hasHydrated()).toBe(true));
    expect(again.getState().sessionId).toBe('session-a');
    expect(again.getState().sets).toHaveLength(1);
  });

  it('keeps a change made before the hydration', async () => {
    let release: () => void = () => undefined;
    const storage = memoryStorage();
    const stored = storeOf('token-a', storage);
    stored.getState().start(startInput('session-a'));
    const slow = {
      ...storage,
      getItem: (key: string) =>
        new Promise<string | null>((resolve) => {
          const value = storage.getItem(key) as string | null;
          release = () => resolve(value);
        }),
    };
    const store = createWorkoutSessionStore(slow, 'test:workout');
    store.getState().bindOwner('token-b');
    store.getState().start(startInput('session-b'));
    release();
    await vi.waitFor(() => expect(store.persist.hasHydrated()).toBe(true));
    expect(store.getState().sessionId).toBe('session-b');
    expect(Object.keys(store.getState().sessions).sort()).toEqual(['token-a', 'token-b']);
  });

  it('discards the old single-session format: no link session can prove that it owns it', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const storage = memoryStorage();
    storage.setItem(
      'test:workout',
      JSON.stringify({
        version: 0,
        state: {
          sessionId: 'old-session',
          sheetId: 'sh1',
          workoutId: 'w1',
          mode: 'SELF_GUIDED',
          startedAt: 5,
          sets: [set('old1', 1)],
          restUntil: null,
          selectedWorkoutId: null,
        },
      }),
    );
    const store = storeOf('token-a', storage);
    await vi.waitFor(() => expect(store.persist.hasHydrated()).toBe(true));
    expect(store.getState()).toMatchObject({ sessionId: null, sets: [], sessions: {} });
    expect(warn).toHaveBeenCalledWith(
      '[workoutSession] discarded a workout session of the old format',
      { version: 0 },
    );
    const rewritten = JSON.parse(String(storage.getItem('test:workout'))) as unknown;
    expect(rewritten).toEqual({
      version: WORKOUT_SESSION_STORAGE_VERSION,
      state: { sessions: {} },
    });
  });

  it('removes a persisted entry with a bad shape and logs it', async () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const storage = memoryStorage();
    storage.setItem(
      'test:workout',
      JSON.stringify({
        version: WORKOUT_SESSION_STORAGE_VERSION,
        state: { sessions: { 'token-a': { sessionId: 'x' }, 'token-b': null } },
      }),
    );
    const store = storeOf('token-a', storage);
    await vi.waitFor(() => expect(store.persist.hasHydrated()).toBe(true));
    expect(store.getState().sessions).toEqual({});
    expect(store.getState().sessionId).toBeNull();
    expect(error).toHaveBeenCalledTimes(2);
  });

  it('keeps the storage bounded: at most `maxSessions` link sessions, the newest first', () => {
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    let clock = 1_000;
    const store = storeOf('token-a', memoryStorage(), 'test:workout', {
      now: () => clock,
      maxSessions: 2,
    });
    for (const owner of ['token-a', 'token-b', 'token-c']) {
      clock += 1;
      store.getState().bindOwner(owner);
      store.getState().start(startInput(`session-${owner}`));
    }
    expect(Object.keys(store.getState().sessions).sort()).toEqual(['token-b', 'token-c']);
    expect(store.getState().sessionId).toBe('session-token-c');
  });

  it('removes the workout of a link session without a change for longer than `maxAgeMs`', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    let clock = 1_000;
    const storage = memoryStorage();
    const options = { now: () => clock, maxAgeMs: 100 };
    const first = storeOf('token-a', storage, 'test:workout', options);
    first.getState().start(startInput('session-a'));
    clock += 101;
    const again = storeOf('token-a', storage, 'test:workout', options);
    await vi.waitFor(() => expect(again.persist.hasHydrated()).toBe(true));
    expect(again.getState().sessions).toEqual({});
    expect(again.getState().sessionId).toBeNull();
  });
});
