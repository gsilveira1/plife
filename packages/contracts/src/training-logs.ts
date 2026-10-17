import { z } from 'zod';
import { CursorQuery, isoDateTime, page, uuid } from './common.js';
import { SessionMode, SessionRecorder } from './enums.js';

export const SetLogInput = z.object({
  /** UUID generated on the client (offline). Re-sending the same id does not duplicate (idempotent). */
  id: uuid,
  exerciseId: uuid,
  setNumber: z.number().int().min(1).max(50),
  reps: z.number().int().min(0).max(1000).optional(),
  loadKg: z.number().min(0).max(1000).optional(),
  done: z.boolean().default(true),
  loggedAt: isoDateTime,
});
export type SetLogInput = z.infer<typeof SetLogInput>;

export const SetLog = SetLogInput.extend({
  sessionId: uuid,
  reps: z.number().int().nullable(),
  loadKg: z.number().nullable(),
});
export type SetLog = z.infer<typeof SetLog>;

/** `POST /link/sessions` (client) and `POST /clients/:id/sessions` (trainer). */
export const StartSessionRequest = z.object({
  id: uuid,
  sheetId: uuid,
  workoutId: uuid,
  startedAt: isoDateTime,
  /** Client link: default SELF_GUIDED. Trainer: default IN_PERSON. Validated against the modality (RN25). */
  mode: SessionMode.optional(),
  /** Trainer may send a complete session in one call. */
  sets: z.array(SetLogInput).max(500).default([]),
  finishedAt: isoDateTime.optional(),
  perceivedEffort: z.number().int().min(1).max(10).optional(),
});
export type StartSessionRequest = z.infer<typeof StartSessionRequest>;

export const AppendSetsRequest = z.object({
  sets: z.array(SetLogInput).min(1).max(200),
});
export type AppendSetsRequest = z.infer<typeof AppendSetsRequest>;

export const FinishSessionRequest = z.object({
  finishedAt: isoDateTime,
  perceivedEffort: z.number().int().min(1).max(10).optional(),
});
export type FinishSessionRequest = z.infer<typeof FinishSessionRequest>;

export const TrainingSession = z.object({
  id: uuid,
  clientId: uuid,
  sheetId: uuid,
  workoutId: uuid,
  workoutName: z.string(),
  startedAt: isoDateTime,
  finishedAt: isoDateTime.nullable(),
  perceivedEffort: z.number().int().nullable(),
  recordedBy: SessionRecorder,
  mode: SessionMode,
  sets: z.array(SetLog),
});
export type TrainingSession = z.infer<typeof TrainingSession>;

export const ListSessionsQuery = CursorQuery.extend({
  sheetId: uuid.optional(),
  from: isoDateTime.optional(),
  to: isoDateTime.optional(),
});
export type ListSessionsQuery = z.infer<typeof ListSessionsQuery>;
export const SessionPage = page(TrainingSession);
export type SessionPage = z.infer<typeof SessionPage>;

/** `GET /clients/:id/progress?exerciseId=`: best load and volume for each session. */
export const ProgressQuery = z.object({
  exerciseId: uuid,
  from: isoDateTime.optional(),
  to: isoDateTime.optional(),
});
export type ProgressQuery = z.infer<typeof ProgressQuery>;

export const ProgressPoint = z.object({
  sessionId: uuid,
  date: isoDateTime,
  maxLoadKg: z.number().nullable(),
  totalVolumeKg: z.number(),
  totalReps: z.number().int(),
  sets: z.number().int(),
});
export type ProgressPoint = z.infer<typeof ProgressPoint>;

export const ProgressResponse = z.object({ exerciseId: uuid, points: z.array(ProgressPoint) });
export type ProgressResponse = z.infer<typeof ProgressResponse>;

/** Trainer dashboard (phase 5). */
export const TrainerDashboard = z.object({
  activeClients: z.number().int(),
  inactiveClients: z.number().int(),
  planLimit: z.number().int().nullable(),
  sessionsLast7Days: z.number().int(),
  pendingAnamneses: z.number().int(),
  clientsWithoutActiveSheet: z.number().int(),
  clientsInactiveFor14Days: z.array(
    z.object({ clientId: uuid, name: z.string(), lastSessionAt: isoDateTime.nullable() }),
  ),
});
export type TrainerDashboard = z.infer<typeof TrainerDashboard>;
