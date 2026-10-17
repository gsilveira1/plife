/**
 * Workout session in progress (RN21, RN22). Typed skeleton persisted in IndexedDB; wave 2 adds the logic
 * (set controls, rest timer, enqueue to the outbox).
 */
import { create, type StoreApi } from 'zustand';
import { createJSONStorage, persist, type StateStorage } from 'zustand/middleware';
import type { SessionMode } from '@personallife/contracts';
import { memoryStorage, type PersistedStore } from './persisted.ts';

export interface LoggedSet {
  /** Client UUID, also the idempotency key of the set. */
  id: string;
  sheetExerciseId: string;
  setNumber: number;
  reps: number | null;
  load: number | null;
  loggedAt: number;
}

export interface WorkoutSessionState {
  /** Client UUID of the session; null when no workout is in progress. */
  sessionId: string | null;
  sheetId: string | null;
  workoutId: string | null;
  mode: SessionMode | null;
  startedAt: number | null;
  sets: LoggedSet[];
  /** Epoch milliseconds when the rest timer ends; null when idle. */
  restUntil: number | null;
}

export interface WorkoutSessionMutators {
  start: (input: {
    sessionId: string;
    sheetId: string;
    workoutId: string;
    mode: SessionMode;
    startedAt?: number;
  }) => void;
  addSet: (set: LoggedSet) => void;
  setRestUntil: (until: number | null) => void;
  finish: () => void;
}

export type WorkoutSessionStore = WorkoutSessionState & WorkoutSessionMutators;

export const WORKOUT_SESSION_STORAGE_KEY = 'personallife:workout-session';

const initial: WorkoutSessionState = {
  sessionId: null,
  sheetId: null,
  workoutId: null,
  mode: null,
  startedAt: null,
  sets: [],
  restUntil: null,
};

export function createWorkoutSessionStore(
  storage: StateStorage = memoryStorage(),
  storageKey = WORKOUT_SESSION_STORAGE_KEY,
): PersistedStore<WorkoutSessionStore> {
  const creator = (set: StoreApi<WorkoutSessionStore>['setState']): WorkoutSessionStore => ({
    ...initial,
    start: ({ sessionId, sheetId, workoutId, mode, startedAt }) =>
      set({
        sessionId,
        sheetId,
        workoutId,
        mode,
        startedAt: startedAt ?? Date.now(),
        sets: [],
        restUntil: null,
      }),
    // RN22: sets are only added, never overwritten.
    addSet: (entry) =>
      set((s) => (s.sets.some((x) => x.id === entry.id) ? {} : { sets: [...s.sets, entry] })),
    setRestUntil: (restUntil) => set({ restUntil }),
    finish: () => set({ ...initial }),
  });
  return create<WorkoutSessionStore>()(
    persist(creator, {
      name: storageKey,
      storage: createJSONStorage(() => storage),
      onRehydrateStorage: () => (_s, error) => {
        if (error) console.error('[workoutSession] failed to read the persisted session', error);
      },
    }),
  );
}
