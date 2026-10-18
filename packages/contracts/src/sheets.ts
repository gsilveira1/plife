import { z } from 'zod';
import { CursorQuery, isoDate, isoDateTime, page, uuid, Versioned } from './common.js';
import { SheetStatus } from './enums.js';
import { ResolvedExerciseMedia } from './exercise-media.js';
import { Exercise } from './exercises.js';

export const WorkoutExerciseInput = z.object({
  /** Client-generated id keeps references stable between saves. Optional on create. */
  id: uuid.optional(),
  exerciseId: uuid,
  order: z.number().int().min(0),
  sets: z.number().int().min(1).max(20),
  /** "8-12", "até a falha" */
  reps: z.string().trim().min(1).max(40),
  /** "20kg", "RPE 8" */
  load: z.string().trim().max(40).optional(),
  restSeconds: z.number().int().min(0).max(1800).optional(),
  notes: z.string().trim().max(500).optional(),
});
export type WorkoutExerciseInput = z.infer<typeof WorkoutExerciseInput>;

export const WorkoutInput = z.object({
  id: uuid.optional(),
  /** "Treino A" */
  name: z.string().trim().min(1).max(60),
  order: z.number().int().min(0),
  items: z.array(WorkoutExerciseInput).max(40),
});
export type WorkoutInput = z.infer<typeof WorkoutInput>;

export const CreateSheetRequest = z.object({
  name: z.string().trim().min(2).max(120),
  goal: z.string().trim().max(500).optional(),
  validUntil: isoDate.optional(),
  workouts: z.array(WorkoutInput).max(10).default([]),
});
export type CreateSheetRequest = z.infer<typeof CreateSheetRequest>;

/** Full replace of a DRAFT or ACTIVE sheet with optimistic concurrency (409 on stale version). */
export const UpdateSheetRequest = CreateSheetRequest.extend(Versioned.shape);
export type UpdateSheetRequest = z.infer<typeof UpdateSheetRequest>;

export const WorkoutExercise = z.object({
  id: uuid,
  exerciseId: uuid,
  order: z.number().int(),
  sets: z.number().int(),
  reps: z.string(),
  load: z.string().nullable(),
  restSeconds: z.number().int().nullable(),
  notes: z.string().nullable(),
});
export type WorkoutExercise = z.infer<typeof WorkoutExercise>;

export const Workout = z.object({
  id: uuid,
  name: z.string(),
  order: z.number().int(),
  items: z.array(WorkoutExercise),
});
export type Workout = z.infer<typeof Workout>;

export const Sheet = z.object({
  id: uuid,
  clientId: uuid,
  trainerId: uuid,
  name: z.string(),
  goal: z.string().nullable(),
  status: SheetStatus,
  activatedAt: isoDateTime.nullable(),
  archivedAt: isoDateTime.nullable(),
  validUntil: isoDate.nullable(),
  copiedFromId: uuid.nullable(),
  workouts: z.array(Workout),
  version: z.number().int(),
  createdAt: isoDateTime,
  updatedAt: isoDateTime,
});
export type Sheet = z.infer<typeof Sheet>;

export const SheetSummary = Sheet.omit({ workouts: true }).extend({
  workoutCount: z.number().int(),
});
export type SheetSummary = z.infer<typeof SheetSummary>;

/** Sheet with the exercises it references, so a client can render it offline. */
export const SheetWithExercises = Sheet.extend({
  exercises: z.array(
    Exercise.pick({
      id: true,
      name: true,
      equipment: true,
      primaryMuscles: true,
      instructions: true,
      mediaUrl: true,
    }).extend({
      /**
       * Additive (patch 1, RN38, section 15.5): the READY media that the client sees, already resolved.
       * An old PWA ignores the field. A cached sheet without the field parses to an empty list.
       */
      media: z.array(ResolvedExerciseMedia).default([]),
    }),
  ),
});
export type SheetWithExercises = z.infer<typeof SheetWithExercises>;

export const ListSheetsQuery = CursorQuery.extend({ status: SheetStatus.optional() });
export type ListSheetsQuery = z.infer<typeof ListSheetsQuery>;
export const SheetPage = page(SheetSummary);
export type SheetPage = z.infer<typeof SheetPage>;

export const DuplicateSheetQuery = z.object({
  /** Target client. Default: the same client. Must be in the same tenant (RN12). */
  clientId: uuid.optional(),
});
export type DuplicateSheetQuery = z.infer<typeof DuplicateSheetQuery>;
