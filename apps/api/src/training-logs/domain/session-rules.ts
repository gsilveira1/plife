import { canRecordSession, nextWorkout } from '@personallife/assessments';
import type {
  ClientModality,
  SessionMode,
  SessionRecorder,
  SheetStatus,
} from '@personallife/contracts';
import { ConflictError, ValidationError } from '../../common/errors/domain-error';

/** RN21: the next workout of a sheet after the last finished one. Null when the sheet has no workouts. */
export function nextWorkoutIdOf(
  workouts: readonly { id: string; order: number }[],
  lastFinishedWorkoutId: string | null,
): string | null {
  return nextWorkout(workouts, lastFinishedWorkoutId);
}

/** RN25: throws 409 `MODALITY_MODE_MISMATCH` when the modality does not accept the recorder and the mode. */
export function assertSessionAllowed(
  modality: ClientModality,
  recordedBy: SessionRecorder,
  mode: SessionMode,
): void {
  if (!canRecordSession(modality, recordedBy, mode)) {
    throw new ConflictError(
      `A ${modality} client does not accept a ${mode} session recorded by ${recordedBy}`,
      'MODALITY_MODE_MISMATCH',
    );
  }
}

export interface SheetWindow {
  status: SheetStatus;
  activatedAt: Date | null;
  archivedAt: Date | null;
}

/**
 * Section 6.3: a session is accepted on the ACTIVE sheet, or on an ARCHIVED sheet when the session
 * started while that sheet was active (an offline record sent after the archive). A DRAFT sheet never
 * accepts a session.
 */
export function sheetAcceptsSessionAt(sheet: SheetWindow, startedAt: Date): boolean {
  if (sheet.status === 'ACTIVE') return true;
  if (sheet.status !== 'ARCHIVED' || !sheet.activatedAt) return false;
  if (startedAt.getTime() < sheet.activatedAt.getTime()) return false;
  return sheet.archivedAt === null || startedAt.getTime() < sheet.archivedAt.getTime();
}

export interface ModalityChangeRow {
  from: ClientModality | null;
  to: ClientModality;
  changedAt: Date;
}

/**
 * RN25: the modality in force at `at`, read from the modality history (RN24). Without a change before
 * `at`, the `from` of the first change applies; without any history, the current modality applies.
 */
export function modalityAt(
  history: readonly ModalityChangeRow[],
  current: ClientModality,
  at: Date,
): ClientModality {
  const sorted = [...history].sort((a, b) => a.changedAt.getTime() - b.changedAt.getTime());
  let result: ClientModality | null = null;
  for (const change of sorted) {
    if (change.changedAt.getTime() <= at.getTime()) result = change.to;
  }
  if (result) return result;
  const first = sorted[0];
  if (first?.from) return first.from;
  return current;
}

/** The workout of a new session. Throws 400 `VALIDATION_FAILED` when the sheet has no such workout. */
export function workoutOfSheet<W extends { id: string }>(
  sheet: { workouts: readonly W[] },
  workoutId: string,
): W {
  const workout = sheet.workouts.find((w) => w.id === workoutId);
  if (!workout) {
    throw new ValidationError('Workout does not belong to the sheet', [
      { path: 'workoutId', message: 'Unknown workout for this sheet' },
    ]);
  }
  return workout;
}

/** The end of a new session, or null. Throws 400 `VALIDATION_FAILED` when it is before the start. */
export function sessionFinishedAt(finishedAt: string | undefined, startedAt: Date): Date | null {
  const end = finishedAt ? new Date(finishedAt) : null;
  if (end && end.getTime() < startedAt.getTime()) {
    throw new ValidationError('finishedAt is before startedAt', [
      { path: 'finishedAt', message: 'Must be after startedAt' },
    ]);
  }
  return end;
}
