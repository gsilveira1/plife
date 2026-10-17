import type { Exercise as ExerciseDto } from '@personallife/contracts';
import type { Exercise } from '../generated/prisma/client';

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
    source: row.source,
    sourceId: row.sourceId,
    active: row.active,
    updatedAt: row.updatedAt.toISOString(),
  };
}
