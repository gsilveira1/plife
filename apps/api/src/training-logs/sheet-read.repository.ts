import { Injectable } from '@nestjs/common';
import type { Sheet, SheetWithExercises, Workout } from '@personallife/contracts';
import type {
  Exercise,
  Prisma,
  Workout as WorkoutRow,
  WorkoutExercise,
  WorkoutSheet,
} from '../generated/prisma/client';
import { ExerciseMediaReader } from '../exercise-media/exercise-media.reader';
import { toSheetExerciseDto } from '../exercises/exercise.mapper';
import type { TenantTx } from '../tenancy/prisma.service';

/** Sheet row with its workouts and items, as the session rules need it. */
export type SheetRow = WorkoutSheet & { workouts: (WorkoutRow & { items: WorkoutExercise[] })[] };

const SHEET_INCLUDE = {
  workouts: { orderBy: { order: 'asc' }, include: { items: { orderBy: { order: 'asc' } } } },
} satisfies Prisma.WorkoutSheetInclude;

export function toWorkoutDto(row: WorkoutRow & { items: WorkoutExercise[] }): Workout {
  return {
    id: row.id,
    name: row.name,
    order: row.order,
    items: row.items.map((item) => ({
      id: item.id,
      exerciseId: item.exerciseId,
      order: item.order,
      sets: item.sets,
      reps: item.reps,
      load: item.load,
      restSeconds: item.restSeconds,
      notes: item.notes,
    })),
  };
}

export function toSheetDto(row: SheetRow): Sheet {
  return {
    id: row.id,
    clientId: row.clientId,
    trainerId: row.trainerId,
    name: row.name,
    goal: row.goal,
    status: row.status,
    activatedAt: row.activatedAt?.toISOString() ?? null,
    archivedAt: row.archivedAt?.toISOString() ?? null,
    validUntil: row.validUntil?.toISOString().slice(0, 10) ?? null,
    copiedFromId: row.copiedFromId,
    workouts: row.workouts.map(toWorkoutDto),
    version: row.version,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

/**
 * Read-only access to the sheets (owned by the `workout-sheets` module). The training logs need the
 * active sheet with its exercises (`GET /link/sheet`) and the window of a sheet for the session rules.
 */
@Injectable()
export class SheetReadRepository {
  constructor(private readonly media: ExerciseMediaReader) {}

  /**
   * The ACTIVE sheet of the client (RN08) with the exercises it references, or null (RN18).
   * The caller gives its transaction, so the reads of one use case share one connection (A4).
   */
  async activeSheetOf(db: TenantTx, clientId: string): Promise<SheetWithExercises | null> {
    const row = await db.workoutSheet.findFirst({
      where: { clientId, status: 'ACTIVE' },
      include: SHEET_INCLUDE,
    });
    if (!row) return null;
    return this.withExercises(db, row);
  }

  /** A sheet of the tenant with its workouts and items, or null. The caller checks the client. */
  sheetById(db: TenantTx, sheetId: string): Promise<SheetRow | null> {
    return db.workoutSheet.findUnique({ where: { id: sheetId }, include: SHEET_INCLUDE });
  }

  /**
   * The exercises of the sheet with their RN38 media (patch 1, section 15.5): one query for the exercises
   * and one query for the media of all of them, in the tenant transaction of the link session.
   */
  private async withExercises(db: TenantTx, row: SheetRow): Promise<SheetWithExercises> {
    const ids = [...new Set(row.workouts.flatMap((w) => w.items.map((i) => i.exerciseId)))];
    const exercises: Exercise[] =
      ids.length === 0 ? [] : await db.exercise.findMany({ where: { id: { in: ids } } });
    const media = await this.media.resolvedByExercise(db, ids);
    return {
      ...toSheetDto(row),
      exercises: exercises.map((exercise) => toSheetExerciseDto(exercise, media.get(exercise.id))),
    };
  }
}
