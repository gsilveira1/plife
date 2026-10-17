import { z } from 'zod';
import { CursorQuery, isoDateTime, page, uuid } from './common.js';
import {
  Equipment,
  ExerciseCategory,
  ExerciseForce,
  ExerciseLevel,
  ExerciseMechanic,
  MuscleGroup,
} from './enums.js';

export const Exercise = z.object({
  id: uuid,
  /** Null = platform library (section 8.3). */
  tenantId: uuid.nullable(),
  name: z.string(),
  category: ExerciseCategory.nullable(),
  level: ExerciseLevel.nullable(),
  force: ExerciseForce.nullable(),
  mechanic: ExerciseMechanic.nullable(),
  equipment: Equipment.nullable(),
  primaryMuscles: z.array(MuscleGroup),
  secondaryMuscles: z.array(MuscleGroup),
  instructions: z.array(z.string()),
  mediaUrl: z.string().nullable(),
  source: z.string().nullable(),
  sourceId: z.string().nullable(),
  /** The admin can disable a platform exercise; it stays in old sheets. */
  active: z.boolean(),
  updatedAt: isoDateTime,
});
export type Exercise = z.infer<typeof Exercise>;

export const SaveExerciseRequest = z.object({
  name: z.string().trim().min(2).max(160),
  category: ExerciseCategory.nullable().optional(),
  level: ExerciseLevel.nullable().optional(),
  force: ExerciseForce.nullable().optional(),
  mechanic: ExerciseMechanic.nullable().optional(),
  equipment: Equipment.nullable().optional(),
  primaryMuscles: z.array(MuscleGroup).max(10).default([]),
  secondaryMuscles: z.array(MuscleGroup).max(10).default([]),
  instructions: z.array(z.string().max(1000)).max(30).default([]),
  /** Review S5: http and https only. A `javascript:` or `data:` URL in a link is a stored XSS. */
  mediaUrl: z
    .url({ protocol: /^https?$/ })
    .nullable()
    .optional(),
  active: z.boolean().optional(),
});
export type SaveExerciseRequest = z.infer<typeof SaveExerciseRequest>;

export const ListExercisesQuery = CursorQuery.extend({
  q: z.string().trim().max(120).optional(),
  category: ExerciseCategory.optional(),
  muscle: MuscleGroup.optional(),
  equipment: Equipment.optional(),
  level: ExerciseLevel.optional(),
  /** `platform`: library only. `tenant`: own exercises only. Default: both. */
  scope: z.enum(['platform', 'tenant', 'all']).default('all'),
  includeInactive: z.coerce.boolean().default(false),
});
export type ListExercisesQuery = z.infer<typeof ListExercisesQuery>;

export const ExercisePage = page(Exercise);
export type ExercisePage = z.infer<typeof ExercisePage>;
