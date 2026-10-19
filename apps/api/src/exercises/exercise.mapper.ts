import type {
  Exercise as ExerciseDto,
  SaveExerciseRequest,
  SheetWithExercises,
} from '@personallife/contracts';
import type { Exercise } from '../generated/prisma/client';

/** One exercise of a sheet, as the trainer area and the client page get it. */
export type SheetExerciseDto = SheetWithExercises['exercises'][number];

export function toExerciseDto(row: Exercise): ExerciseDto {
  return {
    id: row.id,
    tenantId: row.tenantId,
    name: row.name,
    category: row.category,
    level: row.level,
    force: row.force,
    mechanic: row.mechanic,
    equipment: row.equipment,
    primaryMuscles: row.primaryMuscles,
    secondaryMuscles: row.secondaryMuscles,
    instructions: row.instructions,
    mediaUrl: row.mediaUrl,
    nameEn: row.nameEn,
    description: row.description,
    tips: row.tips,
    tags: row.tags,
    met: row.met === null ? null : row.met.toNumber(),
    isUnilateral: row.isUnilateral,
    bodyPart: row.bodyPart,
    source: row.source,
    sourceId: row.sourceId,
    active: row.active,
    updatedAt: row.updatedAt.toISOString(),
  };
}

/**
 * The exercise item of `SheetWithExercises`. `media` is the RN38 list of the exercise, already resolved
 * by `ExerciseMediaReader.resolvedByExercise` (empty when the exercise has no visible READY media).
 */
export function toSheetExerciseDto(
  row: Exercise,
  media: SheetExerciseDto['media'] = [],
): SheetExerciseDto {
  return {
    id: row.id,
    name: row.name,
    equipment: row.equipment,
    primaryMuscles: row.primaryMuscles,
    instructions: row.instructions,
    mediaUrl: row.mediaUrl,
    media,
  };
}

/**
 * The optional fields of a save request: description, tips, tags, isUnilateral (patch 1) and bodyPart
 * (patch 2). A field that the request does not send is not in the result, so an update keeps the stored
 * value. An empty description is null. A null bodyPart clears the stored value.
 */
export function optionalExerciseFields(
  input: SaveExerciseRequest,
): Partial<Pick<Exercise, 'description' | 'tips' | 'tags' | 'isUnilateral' | 'bodyPart'>> {
  return {
    ...(input.description === undefined ? {} : { description: input.description || null }),
    ...(input.tips === undefined ? {} : { tips: input.tips }),
    ...(input.tags === undefined ? {} : { tags: input.tags }),
    ...(input.isUnilateral === undefined ? {} : { isUnilateral: input.isUnilateral }),
    ...(input.bodyPart === undefined ? {} : { bodyPart: input.bodyPart }),
  };
}

/**
 * The fields of a save request that every exercise write stores: the tenant rows (`ExercisesRepository`) and
 * the platform rows of the admin console (finding R-A12: one copy). The caller adds its `active` rule.
 */
export function savedExerciseFields(input: SaveExerciseRequest) {
  return {
    name: input.name,
    category: input.category ?? null,
    level: input.level ?? null,
    force: input.force ?? null,
    mechanic: input.mechanic ?? null,
    equipment: input.equipment ?? null,
    primaryMuscles: input.primaryMuscles,
    secondaryMuscles: input.secondaryMuscles,
    instructions: input.instructions,
    mediaUrl: input.mediaUrl ?? null,
    ...optionalExerciseFields(input),
  };
}
