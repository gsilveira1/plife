/**
 * Workout session in progress (RN21, RN22). Persisted in IndexedDB so the client resumes the session
 * when the page reopens. The store is the local truth of the session; `features/link/workoutActions.ts`
 * mirrors every change into the outbox with the same client-generated ids.
 */
import { create, type StoreApi } from 'zustand';
import { createJSONStorage, persist, type StateStorage } from 'zustand/middleware';
import type { SessionMode } from '@personallife/contracts';
import { memoryStorage, type PersistedStore } from './persisted.ts';

export interface LoggedSet {
  /** Client UUID, also the idempotency key of the set. */
  id: string;
  /** `WorkoutExercise.id` of the sheet (the row of the prescription). */
  sheetExerciseId: string;
  /** `Exercise.id` sent to the API. */
  exerciseId: string;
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
  /** RN21: the workout the client chose by hand for the next session; null = the workout of the day. */
  selectedWorkoutId: string | null;
}

export interface WorkoutSessionMutators {
  start: (input: {
    sessionId: string;
    sheetId: string;
    workoutId: string;
    mode: SessionMode;
    startedAt?: number;
    sets?: LoggedSet[];
  }) => void;
  /** RN22: a set is only added. A repeated id is ignored. */
  addSet: (set: LoggedSet) => void;
  setRestUntil: (until: number | null) => void;
  selectWorkout: (workoutId: string | null) => void;
  finish: () => void;
}

export interface WorkoutSessionSelectors {
  hasSet: (id: string) => boolean;
  /** Sets already logged for one row of the prescription, ordered by set number. */
  setsFor: (sheetExerciseId: string) => LoggedSet[];
  /** True when the persisted session belongs to the given sheet (resume rule, RN22). */
  isOpenFor: (sheetId: string) => boolean;
}

export type WorkoutSessionStore = WorkoutSessionState &
  WorkoutSessionMutators &
  WorkoutSessionSelectors;

export const WORKOUT_SESSION_STORAGE_KEY = 'personallife:workout-session';

const initial: WorkoutSessionState = {
  sessionId: null,
  sheetId: null,
  workoutId: null,
  mode: null,
  startedAt: null,
  sets: [],
  restUntil: null,
  selectedWorkoutId: null,
};

export function createWorkoutSessionStore(
  storage: StateStorage = memoryStorage(),
  storageKey = WORKOUT_SESSION_STORAGE_KEY,
): PersistedStore<WorkoutSessionStore> {
  const creator = (
    set: StoreApi<WorkoutSessionStore>['setState'],
    get: StoreApi<WorkoutSessionStore>['getState'],
  ): WorkoutSessionStore => ({
    ...initial,
    start: ({ sessionId, sheetId, workoutId, mode, startedAt, sets }) =>
      set({
        sessionId,
        sheetId,
        workoutId,
        mode,
        startedAt: startedAt ?? Date.now(),
        sets: sets ?? [],
        restUntil: null,
        selectedWorkoutId: null,
      }),
    addSet: (entry) =>
      set((s) => (s.sets.some((x) => x.id === entry.id) ? {} : { sets: [...s.sets, entry] })),
    setRestUntil: (restUntil) => set({ restUntil }),
    selectWorkout: (selectedWorkoutId) => set({ selectedWorkoutId }),
    finish: () => set({ ...initial }),

    hasSet: (id) => get().sets.some((x) => x.id === id),
    setsFor: (sheetExerciseId) =>
      get()
        .sets.filter((x) => x.sheetExerciseId === sheetExerciseId)
        .sort((a, b) => a.setNumber - b.setNumber),
    isOpenFor: (sheetId) => get().sessionId !== null && get().sheetId === sheetId,
  });
  return create<WorkoutSessionStore>()(
    persist(creator, {
      name: storageKey,
      storage: createJSONStorage(() => storage),
      partialize: (s) =>
        ({
          sessionId: s.sessionId,
          sheetId: s.sheetId,
          workoutId: s.workoutId,
          mode: s.mode,
          startedAt: s.startedAt,
          sets: s.sets,
          restUntil: s.restUntil,
          selectedWorkoutId: s.selectedWorkoutId,
        }) as unknown as WorkoutSessionStore,
      onRehydrateStorage: () => (_s, error) => {
        if (error) console.error('[workoutSession] failed to read the persisted session', error);
      },
    }),
  );
}
