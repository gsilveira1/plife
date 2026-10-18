/**
 * Use cases of the workout session (section 6.3). Every write goes to the outbox with a stable
 * client-generated id, then a flush runs at once. Offline, the entries wait for the `online` event.
 * Each entry belongs to the current link session (finding A2): the sync store binding gives the owner.
 */
import type { SessionMode } from '@personallife/contracts/enums';
import type { TrainingSession } from '@personallife/contracts/training-logs';
import type { PersonalLifeDb } from '../../offline/db.ts';
import { getDb } from '../../offline/db.ts';
import { enqueue, flush, pendingCount } from '../../offline/outbox.ts';
import type { FlushResult } from '../../offline/outbox.ts';
import type { HttpClient } from '../../services/http.ts';
import type { createSyncStore } from '../../stores/syncStore.ts';
import type { createWorkoutSessionStore, LoggedSet } from '../../stores/workoutSessionStore.ts';

export interface WorkoutPorts {
  http: HttpClient;
  workoutSessionStore: ReturnType<typeof createWorkoutSessionStore>;
  syncStore: ReturnType<typeof createSyncStore>;
  db?: () => PersonalLifeDb;
  uuid?: () => string;
  now?: () => number;
}

function uuidOf(ports: WorkoutPorts): string {
  return ports.uuid ? ports.uuid() : crypto.randomUUID();
}

function nowOf(ports: WorkoutPorts): number {
  return ports.now ? ports.now() : Date.now();
}

/** The link session that owns the new entries. A write without a session is a defect: it throws. */
function ownerOf(ports: WorkoutPorts): string {
  const owner = ports.syncStore.getState().outboxOwner();
  if (!owner) throw new Error('No link session owns the outbox');
  return owner;
}

async function refreshPending(ports: WorkoutPorts): Promise<void> {
  const owner = ports.syncStore.getState().outboxOwner();
  ports.syncStore.getState().setPendingCount(await pendingCount(ports.db ?? getDb, 'link', owner));
}

/** Runs the outbox flush. Never throws: the sync store records the result. */
export function flushNow(ports: WorkoutPorts): Promise<FlushResult> {
  return ports.syncStore
    .getState()
    .runFlush(flush, { db: ports.db, http: ports.http, scope: 'link' });
}

export interface StartWorkoutInput {
  sheetId: string;
  workoutId: string;
  mode?: SessionMode;
}

/** Starts a session locally (uuid v4) and enqueues `POST /v1/link/sessions`. Returns the session id. */
export async function startWorkout(ports: WorkoutPorts, input: StartWorkoutInput): Promise<string> {
  const owner = ownerOf(ports);
  const sessionId = uuidOf(ports);
  const startedAt = nowOf(ports);
  const mode = input.mode ?? 'SELF_GUIDED';
  ports.workoutSessionStore
    .getState()
    .start({ sessionId, sheetId: input.sheetId, workoutId: input.workoutId, mode, startedAt });
  await enqueue(
    {
      id: sessionId,
      method: 'POST',
      path: '/v1/link/sessions',
      body: {
        id: sessionId,
        sheetId: input.sheetId,
        workoutId: input.workoutId,
        startedAt: new Date(startedAt).toISOString(),
        mode,
      },
      idempotencyKey: sessionId,
      scope: 'link',
      owner,
    },
    ports.db,
  );
  await refreshPending(ports);
  void flushNow(ports);
  return sessionId;
}

/** Resumes a session that the server reports as open (RN22) when this device has no local copy. */
export function resumeSession(
  ports: WorkoutPorts,
  session: TrainingSession,
  sheetExerciseIdOf: (exerciseId: string, setNumber: number) => string,
): void {
  ports.workoutSessionStore.getState().start({
    sessionId: session.id,
    sheetId: session.sheetId,
    workoutId: session.workoutId,
    mode: session.mode,
    startedAt: Date.parse(session.startedAt),
    sets: session.sets.map((set) => ({
      id: set.id,
      sheetExerciseId: sheetExerciseIdOf(set.exerciseId, set.setNumber),
      exerciseId: set.exerciseId,
      setNumber: set.setNumber,
      reps: set.reps,
      load: set.loadKg,
      loggedAt: Date.parse(set.loggedAt),
    })),
  });
}

export interface LogSetInput {
  sheetExerciseId: string;
  exerciseId: string;
  setNumber: number;
  reps: number | null;
  load: number | null;
}

/** Marks a set as done: adds it to the store and enqueues `POST /v1/link/sessions/:id/sets` with its id. */
export async function logSet(ports: WorkoutPorts, input: LogSetInput): Promise<LoggedSet> {
  const state = ports.workoutSessionStore.getState();
  if (!state.sessionId) throw new Error('No workout session in progress');
  const owner = ownerOf(ports);
  const set: LoggedSet = {
    id: uuidOf(ports),
    sheetExerciseId: input.sheetExerciseId,
    exerciseId: input.exerciseId,
    setNumber: input.setNumber,
    reps: input.reps,
    load: input.load,
    loggedAt: nowOf(ports),
  };
  state.addSet(set);
  await enqueue(
    {
      id: set.id,
      method: 'POST',
      path: `/v1/link/sessions/${state.sessionId}/sets`,
      body: {
        sets: [
          {
            id: set.id,
            exerciseId: set.exerciseId,
            setNumber: set.setNumber,
            ...(set.reps === null ? {} : { reps: set.reps }),
            ...(set.load === null ? {} : { loadKg: set.load }),
            done: true,
            loggedAt: new Date(set.loggedAt).toISOString(),
          },
        ],
      },
      idempotencyKey: set.id,
      scope: 'link',
      owner,
    },
    ports.db,
  );
  await refreshPending(ports);
  void flushNow(ports);
  return set;
}

/** Finishes the session: enqueues `PATCH /v1/link/sessions/:id` and clears the local session. */
export async function finishWorkout(ports: WorkoutPorts, perceivedEffort: number): Promise<void> {
  const state = ports.workoutSessionStore.getState();
  if (!state.sessionId) throw new Error('No workout session in progress');
  const owner = ownerOf(ports);
  const sessionId = state.sessionId;
  await enqueue(
    {
      id: `${sessionId}:finish`,
      method: 'PATCH',
      path: `/v1/link/sessions/${sessionId}`,
      body: { finishedAt: new Date(nowOf(ports)).toISOString(), perceivedEffort },
      idempotencyKey: `${sessionId}:finish`,
      scope: 'link',
      owner,
    },
    ports.db,
  );
  state.finish(sessionId);
  await refreshPending(ports);
  void flushNow(ports);
}
