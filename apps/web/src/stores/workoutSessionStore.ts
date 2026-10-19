/**
 * Workout session in progress (RN21, RN22). Persisted in IndexedDB so the client resumes the session
 * when the page reopens. The store is the local truth of the session; `features/link/workoutActions.ts`
 * mirrors every change into the outbox with the same client-generated ids.
 *
 * Shared device (follow-up 7 of the MVP review): the store keeps one workout state for each link
 * session, keyed by the link token (the same key as the outbox owner). The container binds the
 * current link session with `bindOwner`. The top-level fields show only the state of that owner.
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

export interface OwnedWorkoutSession extends WorkoutSessionState {
  /** Epoch milliseconds of the last change. The oldest entries go first when the store is full. */
  updatedAt: number;
}

export interface WorkoutSessionOwnership {
  /** Key of the link session (the link token) that the top-level fields show; null shows nothing. */
  owner: string | null;
  /** The workout state of each link session on this device, keyed by the link token. */
  sessions: Record<string, OwnedWorkoutSession>;
}

export interface WorkoutSessionMutators {
  /** Shows the state of this link session. A write without an owner is a defect: it throws. */
  bindOwner: (owner: string | null) => void;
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
  /** Removes the session `sessionId` (default: the session on the screen) of each owner. */
  finish: (sessionId?: string) => void;
}

export interface WorkoutSessionSelectors {
  hasSet: (id: string) => boolean;
  /** Sets already logged for one row of the prescription, ordered by set number. */
  setsFor: (sheetExerciseId: string) => LoggedSet[];
  /** True when the persisted session belongs to the given sheet (resume rule, RN22). */
  isOpenFor: (sheetId: string) => boolean;
}

export type WorkoutSessionStore = WorkoutSessionState &
  WorkoutSessionOwnership &
  WorkoutSessionMutators &
  WorkoutSessionSelectors;

export const WORKOUT_SESSION_STORAGE_KEY = 'personallife:workout-session';
/** Version 1 keys the state by link session. Version 0 kept one session for each device. */
export const WORKOUT_SESSION_STORAGE_VERSION = 1;
/** Maximum number of link sessions with a workout state on one device. */
export const MAX_WORKOUT_SESSIONS = 10;
/** An entry without a change for the life of a link session (30 days) is removed. */
export const WORKOUT_SESSION_MAX_AGE_MS = 30 * 24 * 60 * 60 * 1000;

export interface WorkoutSessionOptions {
  now?: () => number;
  maxSessions?: number;
  maxAgeMs?: number;
}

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

/** The workout fields of a state or an entry. No entry gives the empty state. */
function viewOf(source: WorkoutSessionState | undefined): WorkoutSessionState {
  if (!source) return { ...initial, sets: [] };
  return {
    sessionId: source.sessionId,
    sheetId: source.sheetId,
    workoutId: source.workoutId,
    mode: source.mode,
    startedAt: source.startedAt,
    sets: source.sets,
    restUntil: source.restUntil,
    selectedWorkoutId: source.selectedWorkoutId,
  };
}

function isOwnedSession(value: unknown): value is OwnedWorkoutSession {
  if (typeof value !== 'object' || value === null) return false;
  const entry = value as Partial<OwnedWorkoutSession>;
  return Array.isArray(entry.sets) && typeof entry.updatedAt === 'number';
}

/** Reads the persisted entries. An entry with a bad shape is removed and logged. */
function storedSessions(persisted: unknown): Record<string, OwnedWorkoutSession> {
  const raw = (persisted as { sessions?: unknown } | undefined)?.sessions;
  if (typeof raw !== 'object' || raw === null) return {};
  const sessions: Record<string, OwnedWorkoutSession> = {};
  for (const [owner, entry] of Object.entries(raw)) {
    if (isOwnedSession(entry)) sessions[owner] = entry;
    else console.error('[workoutSession] removed a persisted entry with a bad shape', { owner });
  }
  return sessions;
}

export function createWorkoutSessionStore(
  storage: StateStorage = memoryStorage(),
  storageKey = WORKOUT_SESSION_STORAGE_KEY,
  options: WorkoutSessionOptions = {},
): PersistedStore<WorkoutSessionStore> {
  const now = options.now ?? (() => Date.now());
  const maxSessions = options.maxSessions ?? MAX_WORKOUT_SESSIONS;
  const maxAgeMs = options.maxAgeMs ?? WORKOUT_SESSION_MAX_AGE_MS;

  /** Keeps the storage size bounded: removes old entries, then the oldest above the maximum. */
  const bounded = (
    sessions: Record<string, OwnedWorkoutSession>,
  ): Record<string, OwnedWorkoutSession> => {
    const limit = now() - maxAgeMs;
    const kept = Object.entries(sessions)
      .filter(([, entry]) => entry.updatedAt >= limit)
      .sort(([, a], [, b]) => b.updatedAt - a.updatedAt)
      .slice(0, maxSessions);
    if (kept.length < Object.keys(sessions).length) {
      console.warn('[workoutSession] removed old workout states of other link sessions', {
        removed: Object.keys(sessions).length - kept.length,
      });
    }
    return Object.fromEntries(kept);
  };

  const creator = (
    set: StoreApi<WorkoutSessionStore>['setState'],
    get: StoreApi<WorkoutSessionStore>['getState'],
  ): WorkoutSessionStore => {
    /** Applies a change to the state of the current owner and to its persisted entry. */
    const write = (change: (view: WorkoutSessionState) => Partial<WorkoutSessionState> | null) =>
      set((s) => {
        if (!s.owner) throw new Error('No link session owns the workout session');
        const patch = change(viewOf(s));
        if (!patch) return {};
        const entry: OwnedWorkoutSession = { ...viewOf(s), ...patch, updatedAt: now() };
        return { ...patch, sessions: bounded({ ...s.sessions, [s.owner]: entry }) };
      });

    return {
      ...initial,
      owner: null,
      sessions: {},

      bindOwner: (owner) =>
        set((s) =>
          s.owner === owner
            ? {}
            : { owner, ...viewOf(owner === null ? undefined : s.sessions[owner]) },
        ),
      start: ({ sessionId, sheetId, workoutId, mode, startedAt, sets }) =>
        write(() => ({
          sessionId,
          sheetId,
          workoutId,
          mode,
          startedAt: startedAt ?? now(),
          sets: sets ?? [],
          restUntil: null,
          selectedWorkoutId: null,
        })),
      addSet: (entry) =>
        write((s) => (s.sets.some((x) => x.id === entry.id) ? null : { sets: [...s.sets, entry] })),
      setRestUntil: (restUntil) => write(() => ({ restUntil })),
      selectWorkout: (selectedWorkoutId) => write(() => ({ selectedWorkoutId })),
      finish: (sessionId) =>
        set((s) => {
          const id = sessionId ?? s.sessionId;
          // Without a session, only the entry of the current owner goes (its workout choice).
          const removed = (owner: string, entry: OwnedWorkoutSession) =>
            id === null ? owner === s.owner : entry.sessionId === id;
          const sessions = Object.fromEntries(
            Object.entries(s.sessions).filter(([owner, entry]) => !removed(owner, entry)),
          );
          const shown = id === null || s.sessionId === id;
          return shown ? { ...viewOf(undefined), sessions } : { sessions };
        }),

      hasSet: (id) => get().sets.some((x) => x.id === id),
      setsFor: (sheetExerciseId) =>
        get()
          .sets.filter((x) => x.sheetExerciseId === sheetExerciseId)
          .sort((a, b) => a.setNumber - b.setNumber),
      isOpenFor: (sheetId) => get().sessionId !== null && get().sheetId === sheetId,
    };
  };

  return create<WorkoutSessionStore>()(
    persist(creator, {
      name: storageKey,
      version: WORKOUT_SESSION_STORAGE_VERSION,
      storage: createJSONStorage(() => storage),
      partialize: (s) => ({ sessions: s.sessions }) as unknown as WorkoutSessionStore,
      migrate: (persisted, version) => {
        if (version < WORKOUT_SESSION_STORAGE_VERSION) {
          // Version 0 has no owner: no link session can prove that it made the session. The server
          // keeps the open session and its sets, so the client can resume it (RN22).
          if ((persisted as { sessionId?: unknown } | undefined)?.sessionId) {
            console.warn('[workoutSession] discarded a workout session of the old format', {
              version,
            });
          }
          return { sessions: {} } as unknown as WorkoutSessionStore;
        }
        return persisted as WorkoutSessionStore;
      },
      merge: (persisted, current) => {
        // Changes made before the hydration stay: they are newer than the storage.
        const sessions = bounded({ ...storedSessions(persisted), ...current.sessions });
        const shown = current.owner === null ? undefined : sessions[current.owner];
        return { ...current, sessions, ...viewOf(shown) };
      },
      onRehydrateStorage: () => (_s, error) => {
        if (error) console.error('[workoutSession] failed to read the persisted session', error);
      },
    }),
  );
}
