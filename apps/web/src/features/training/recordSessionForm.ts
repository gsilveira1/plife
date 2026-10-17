/**
 * Pure logic of the in-person session form (RN25). The trainer records a complete session in one call:
 * the sets, the start, and the finish. No React here, so the rules have plain unit tests.
 */
import type {
  SessionMode,
  SetLogInput,
  StartSessionRequest,
  Workout,
} from '@personallife/contracts';
import { parseLoadPrescription, parseRepsPrescription } from './prescription.ts';

export const DEFAULT_DURATION_MINUTES = 60;
export const MAX_DURATION_MINUTES = 600;

export interface SetDraft {
  done: boolean;
  /** Text of the input, so an empty field stays empty. */
  reps: string;
  load: string;
}

export interface RecordDraft {
  workoutId: string;
  mode: SessionMode;
  /** Value of a `datetime-local` input (local time, `yyyy-mm-ddThh:mm`). */
  startedAtLocal: string;
  durationMinutes: string;
  /** '' when the trainer does not give the effort. */
  effort: string;
  /** Rows of each workout item, by `WorkoutExercise.id`. */
  sets: Record<string, SetDraft[]>;
}

export type RecordField =
  'workoutId' | 'startedAtLocal' | 'durationMinutes' | 'sets' | `set:${string}`;
export type RecordErrors = Partial<Record<RecordField, 'required' | 'invalid'>>;

const pad = (value: number) => String(value).padStart(2, '0');

/** Formats a time for a `datetime-local` input, in local time and to the minute. */
export function toLocalInput(ms: number): string {
  const d = new Date(ms);
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

/** One row for each prescribed set, filled with the prescription and marked as done. */
export function initialSets(workout: Workout | undefined): Record<string, SetDraft[]> {
  const result: Record<string, SetDraft[]> = {};
  for (const item of workout?.items ?? []) {
    const reps = parseRepsPrescription(item.reps);
    const load = parseLoadPrescription(item.load);
    result[item.id] = Array.from({ length: Math.max(1, item.sets) }, () => ({
      done: true,
      reps: reps === null ? '' : String(reps),
      load: load === null ? '' : String(load),
    }));
  }
  return result;
}

export function initialDraft(workout: Workout | undefined, nowMs: number): RecordDraft {
  return {
    workoutId: workout?.id ?? '',
    mode: 'IN_PERSON',
    startedAtLocal: toLocalInput(nowMs - DEFAULT_DURATION_MINUTES * 60_000),
    durationMinutes: String(DEFAULT_DURATION_MINUTES),
    effort: '',
    sets: initialSets(workout),
  };
}

function parseNumber(text: string): number | null {
  const trimmed = text.trim().replace(',', '.');
  if (trimmed === '') return null;
  const value = Number(trimmed);
  return Number.isFinite(value) ? value : Number.NaN;
}

/** The request without the ids: two equal drafts give the same signature. */
export interface SessionPayload {
  sheetId: string;
  workoutId: string;
  startedAt: string;
  finishedAt: string;
  mode: SessionMode;
  perceivedEffort?: number;
  sets: Omit<SetLogInput, 'id'>[];
}

export type BuildResult =
  { ok: true; payload: SessionPayload } | { ok: false; errors: RecordErrors };

/** Validates the draft and builds the payload. Only the rows marked as done become sets. */
export function buildPayload(
  sheetId: string,
  workout: Workout | undefined,
  draft: RecordDraft,
): BuildResult {
  const errors: RecordErrors = {};
  if (!workout || workout.id !== draft.workoutId) errors.workoutId = 'required';

  const startedMs = Date.parse(draft.startedAtLocal);
  if (draft.startedAtLocal === '') errors.startedAtLocal = 'required';
  else if (Number.isNaN(startedMs)) errors.startedAtLocal = 'invalid';

  const duration = parseNumber(draft.durationMinutes);
  if (duration === null) errors.durationMinutes = 'required';
  else if (!Number.isInteger(duration) || duration < 1 || duration > MAX_DURATION_MINUTES)
    errors.durationMinutes = 'invalid';

  const sets: Omit<SetLogInput, 'id'>[] = [];
  const finishedAt =
    errors.startedAtLocal || errors.durationMinutes || duration === null
      ? ''
      : new Date(startedMs + duration * 60_000).toISOString();
  const numberByExercise = new Map<string, number>();
  for (const item of workout?.items ?? []) {
    (draft.sets[item.id] ?? []).forEach((row, index) => {
      if (!row.done) return;
      const reps = parseNumber(row.reps);
      const load = parseNumber(row.load);
      const repsBad = reps !== null && (!Number.isInteger(reps) || reps < 0 || reps > 1000);
      const loadBad = load !== null && (Number.isNaN(load) || load < 0 || load > 1000);
      if (repsBad || loadBad) {
        errors[`set:${item.id}:${index}`] = 'invalid';
        return;
      }
      const setNumber = (numberByExercise.get(item.exerciseId) ?? 0) + 1;
      numberByExercise.set(item.exerciseId, setNumber);
      sets.push({
        exerciseId: item.exerciseId,
        setNumber,
        ...(reps === null ? {} : { reps }),
        ...(load === null ? {} : { loadKg: load }),
        done: true,
        loggedAt: finishedAt,
      });
    });
  }
  if (Object.keys(errors).length === 0 && sets.length === 0) errors.sets = 'required';
  if (Object.keys(errors).length > 0 || !workout) return { ok: false, errors };

  const effort = parseNumber(draft.effort);
  return {
    ok: true,
    payload: {
      sheetId,
      workoutId: workout.id,
      startedAt: new Date(startedMs).toISOString(),
      finishedAt,
      mode: draft.mode,
      ...(effort === null || Number.isNaN(effort) ? {} : { perceivedEffort: effort }),
      sets,
    },
  };
}

/**
 * Gives the payload its ids. The same payload keeps the same ids (and the same `Idempotency-Key`), so a
 * retry after a lost answer does not record a second session. A changed payload gets new ids.
 */
export function createIdAssigner(uuid: () => string = () => crypto.randomUUID()) {
  let last: { signature: string; request: StartSessionRequest } | null = null;
  return (payload: SessionPayload): StartSessionRequest => {
    const signature = JSON.stringify(payload);
    if (last && last.signature === signature) return last.request;
    const request: StartSessionRequest = {
      id: uuid(),
      ...payload,
      sets: payload.sets.map((set) => ({ id: uuid(), ...set })),
    };
    last = { signature, request };
    return request;
  };
}
