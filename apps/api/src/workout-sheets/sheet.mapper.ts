import type {
  Sheet as SheetDto,
  SheetSummary,
  SheetWithExercises,
  Workout as WorkoutDto,
  WorkoutExercise as WorkoutExerciseDto,
} from '@personallife/contracts';
import type {
  Exercise,
  Prisma,
  Workout,
  WorkoutExercise,
  WorkoutSheet,
} from '../generated/prisma/client';
import { toSheetExerciseDto } from '../exercises/exercise.mapper';
import type { SheetExerciseDto } from '../exercises/exercise.mapper';

export type WorkoutRow = Workout & { items: WorkoutExercise[] };
export type SheetRow = WorkoutSheet & { workouts: WorkoutRow[] };
export type SheetSummaryRow = WorkoutSheet & { _count: { workouts: number } };

/**
 * Workouts and items ordered by `order`, as the mapper expects. The sheet routes and the read-only sheet
 * access of the training logs (`SheetReadRepository`) load a `SheetRow` with it (finding A10: one mapper).
 */
export const SHEET_INCLUDE = {
  workouts: {
    orderBy: { order: 'asc' },
    include: { items: { orderBy: { order: 'asc' } } },
  },
} satisfies Prisma.WorkoutSheetInclude;

function isoDate(value: Date | null): string | null {
  return value ? value.toISOString().slice(0, 10) : null;
}

function base(row: WorkoutSheet): Omit<SheetDto, 'workouts'> {
  return {
    id: row.id,
    clientId: row.clientId,
    trainerId: row.trainerId,
    name: row.name,
    goal: row.goal,
    status: row.status,
    activatedAt: row.activatedAt?.toISOString() ?? null,
    archivedAt: row.archivedAt?.toISOString() ?? null,
    validUntil: isoDate(row.validUntil),
    copiedFromId: row.copiedFromId,
    version: row.version,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

export function toWorkoutExerciseDto(row: WorkoutExercise): WorkoutExerciseDto {
  return {
    id: row.id,
    exerciseId: row.exerciseId,
    order: row.order,
    sets: row.sets,
    reps: row.reps,
    load: row.load,
    restSeconds: row.restSeconds,
    notes: row.notes,
  };
}

/** Workouts and items come sorted by `order` from the repository; the mapper sorts again to be safe. */
export function toWorkoutDto(row: WorkoutRow): WorkoutDto {
  return {
    id: row.id,
    name: row.name,
    order: row.order,
    items: [...row.items].sort((a, b) => a.order - b.order).map(toWorkoutExerciseDto),
  };
}

export function toSheetDto(row: SheetRow): SheetDto {
  return {
    ...base(row),
    workouts: [...row.workouts].sort((a, b) => a.order - b.order).map(toWorkoutDto),
  };
}

export function toSheetSummaryDto(row: SheetSummaryRow): SheetSummary {
  return { ...base(row), workoutCount: row._count.workouts };
}

/** `media` maps an exercise id to its RN38 list (`ExerciseMediaReader.resolvedByExercise`). */
export function toSheetWithExercisesDto(
  row: SheetRow,
  exercises: Exercise[],
  media: ReadonlyMap<string, SheetExerciseDto['media']> = new Map(),
): SheetWithExercises {
  return {
    ...toSheetDto(row),
    exercises: exercises.map((exercise) => toSheetExerciseDto(exercise, media.get(exercise.id))),
  };
}

/** Every exercise id referenced by a sheet row (for the visibility check and the `full` view). */
export function exerciseIdsOf(row: SheetRow): string[] {
  return [...new Set(row.workouts.flatMap((w) => w.items.map((i) => i.exerciseId)))];
}
