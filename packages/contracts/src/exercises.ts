import { z } from 'zod';
import { CursorQuery, isoDateTime, page, uuid } from './common.js';
import {
  BodyPart,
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
  /** Expand phase of patch 1: section 15.8 step 1 removes this field later. Use `ExerciseMedia`. */
  mediaUrl: z.string().nullable(),
  /** Additive (patch 1, section 8.3): the original English name. The search reads it too. */
  nameEn: z.string().nullable().default(null),
  /** Additive (patch 1, section 8.3): a short description (pt-BR for the RepDB library). */
  description: z.string().nullable().default(null),
  /** Additive (patch 1): execution tips. */
  tips: z.array(z.string()).default([]),
  /** Additive (patch 1): RepDB tags, for example `knee_safe` or `no_axial_load`. */
  tags: z.array(z.string()).default([]),
  /** Additive (patch 1): metabolic equivalent of the task. */
  met: z.number().nullable().default(null),
  /** Additive (patch 1): true when the exercise works one side at a time. */
  isUnilateral: z.boolean().default(false),
  /** Additive (patch 2, section 8.3): the RepDB body part. Null for an exercise without one. */
  bodyPart: BodyPart.nullable().default(null),
  source: z.string().nullable(),
  sourceId: z.string().nullable(),
  /** The admin can disable a platform exercise; it stays in old sheets. */
  active: z.boolean(),
  updatedAt: isoDateTime,
});
export type Exercise = z.infer<typeof Exercise>;

/** A tag of an exercise: lowercase letters, digits, `_`, and `-` (the RepDB format, for example `knee_safe`). */
export const ExerciseTag = z
  .string()
  .trim()
  .regex(/^[a-z0-9][a-z0-9_-]{0,39}$/);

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
  /**
   * Additive (patch 1). These fields have no default: when a request does not send a field, the API keeps
   * the stored value. Thus, an old PWA does not erase the tips and tags of the RepDB import.
   */
  tips: z.array(z.string().trim().min(1).max(500)).max(20).optional(),
  /** Additive (patch 1, section 8.3). Null clears the stored description. */
  description: z.string().trim().max(2000).nullable().optional(),
  tags: z.array(ExerciseTag).max(20).optional(),
  isUnilateral: z.boolean().optional(),
  /** Additive (patch 2). No default: when a request does not send it, the API keeps the stored value. */
  bodyPart: BodyPart.nullable().optional(),
});
export type SaveExerciseRequest = z.infer<typeof SaveExerciseRequest>;

export const ListExercisesQuery = CursorQuery.extend({
  q: z.string().trim().max(120).optional(),
  category: ExerciseCategory.optional(),
  muscle: MuscleGroup.optional(),
  equipment: Equipment.optional(),
  level: ExerciseLevel.optional(),
  /** Additive (patch 2, section 8.3): filter by the body part. */
  bodyPart: BodyPart.optional(),
  /** `platform`: library only. `tenant`: own exercises only. Default: both. */
  scope: z.enum(['platform', 'tenant', 'all']).default('all'),
  includeInactive: z.coerce.boolean().default(false),
});
export type ListExercisesQuery = z.infer<typeof ListExercisesQuery>;

export const ExercisePage = page(Exercise);
export type ExercisePage = z.infer<typeof ExercisePage>;
