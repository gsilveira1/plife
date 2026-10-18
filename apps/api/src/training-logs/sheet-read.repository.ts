import { Injectable } from '@nestjs/common';
import type { SheetWithExercises } from '@personallife/contracts';
import type { Exercise } from '../generated/prisma/client';
import { ExerciseMediaReader } from '../exercise-media/exercise-media.reader';
import type { TenantTx } from '../tenancy/prisma.service';
import {
  SHEET_INCLUDE,
  exerciseIdsOf,
  toSheetWithExercisesDto,
} from '../workout-sheets/sheet.mapper';
import type { SheetRow } from '../workout-sheets/sheet.mapper';

/**
 * Read-only access to the sheets (owned by the `workout-sheets` module). The training logs need the
 * active sheet with its exercises (`GET /link/sheet`) and the window of a sheet for the session rules.
 * The rows and the DTOs come from the sheet mapper of `workout-sheets` (finding A10: one mapper).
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
    const ids = exerciseIdsOf(row);
    const exercises: Exercise[] =
      ids.length === 0 ? [] : await db.exercise.findMany({ where: { id: { in: ids } } });
    const media = await this.media.resolvedByExercise(db, ids);
    return toSheetWithExercisesDto(row, exercises, media);
  }
}
