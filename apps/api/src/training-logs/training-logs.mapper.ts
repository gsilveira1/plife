import type { RecentSession, TrainingSession } from '@personallife/contracts';
import type { Prisma, SetLog, TrainingSession as SessionRow } from '../generated/prisma/client';

export type SessionWithSets = SessionRow & { sets: SetLog[]; workout: { name: string } };
export type SessionSummaryRow = SessionRow & {
  workout: { name: string };
  _count: { sets: number };
};

export const SESSION_INCLUDE = {
  sets: { orderBy: [{ loggedAt: 'asc' }, { setNumber: 'asc' }] },
  workout: { select: { name: true } },
} satisfies Prisma.TrainingSessionInclude;

export const SESSION_SUMMARY_INCLUDE = {
  workout: { select: { name: true } },
  _count: { select: { sets: true } },
} satisfies Prisma.TrainingSessionInclude;

export function toSessionDto(row: SessionWithSets): TrainingSession {
  return {
    id: row.id,
    clientId: row.clientId,
    sheetId: row.sheetId,
    workoutId: row.workoutId,
    workoutName: row.workout.name,
    startedAt: row.startedAt.toISOString(),
    finishedAt: row.finishedAt?.toISOString() ?? null,
    perceivedEffort: row.perceivedEffort,
    recordedBy: row.recordedBy,
    mode: row.mode,
    sets: row.sets.map((set) => ({
      id: set.id,
      sessionId: set.sessionId,
      exerciseId: set.exerciseId,
      setNumber: set.setNumber,
      reps: set.reps,
      loadKg: set.loadKg === null ? null : Number(set.loadKg),
      done: set.done,
      loggedAt: set.loggedAt.toISOString(),
    })),
  };
}

export function toRecentSessionDto(row: SessionSummaryRow): RecentSession {
  return {
    id: row.id,
    workoutId: row.workoutId,
    workoutName: row.workout.name,
    startedAt: row.startedAt.toISOString(),
    finishedAt: row.finishedAt?.toISOString() ?? null,
    setCount: row._count.sets,
  };
}
