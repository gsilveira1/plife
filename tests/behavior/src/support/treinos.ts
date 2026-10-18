/**
 * Data and state of the training steps (features/treinos). The client, the exercises, and the sheet go
 * directly into the database (BDD_DATABASE_URL), because the clients and the sheets are other slices.
 * The link, the PIN, the unlock, and the consent use the API.
 */
import { randomUUID } from 'node:crypto';
import type { ClientModality, TrainingSession, UnlockResponse } from '@personallife/contracts';
import { insertClient, query, trainerIds } from './db.js';
import { trainerCredentials, type ApiWorld } from './world.js';

export const PIN = '246810';

export interface SheetFixture {
  id: string;
  workouts: { id: string; name: string; exerciseIds: string[] }[];
}

export interface TreinosState {
  clientId?: string;
  sheet?: SheetFixture;
  linkSession?: string;
  sessionBody?: Record<string, unknown>;
  idempotencyKey?: string;
  set?: Record<string, unknown>;
}

const states = new WeakMap<ApiWorld, TreinosState>();

export function stateOf(world: ApiWorld): TreinosState {
  let state = states.get(world);
  if (!state) {
    state = {};
    states.set(world, state);
  }
  return state;
}

export function required<T>(value: T | undefined, what: string): T {
  if (value === undefined) throw new Error(`${what} was not prepared in this scenario`);
  return value;
}

async function insertExercise(tenantId: string, name: string): Promise<string> {
  const rows = await query<{ id: string }>(
    `INSERT INTO "exercises" ("id", "tenantId", "name", "primaryMuscles", "secondaryMuscles", "instructions", "createdAt", "updatedAt")
     VALUES (gen_random_uuid(), $1, $2, '{}', '{}', '{}', now(), now()) RETURNING "id"`,
    [tenantId, name],
  );
  return rows[0]!.id;
}

/** An ACTIVE sheet with the workouts A and B, two exercises each, activated `activatedMinutesAgo` ago. */
export async function insertActiveSheet(
  tenantId: string,
  trainerId: string,
  clientId: string,
  activatedMinutesAgo = 180,
): Promise<SheetFixture> {
  const exercises = [
    await insertExercise(tenantId, `Supino BDD ${Date.now()}`),
    await insertExercise(tenantId, `Agachamento BDD ${Date.now()}`),
  ];
  return insertSheetWith(tenantId, trainerId, clientId, exercises, activatedMinutesAgo);
}

/** An ACTIVE sheet with the workouts A and B, each with the given exercises (in this order). */
export async function insertSheetWith(
  tenantId: string,
  trainerId: string,
  clientId: string,
  exercises: string[],
  activatedMinutesAgo = 180,
): Promise<SheetFixture> {
  const sheetId = randomUUID();
  await query(
    `INSERT INTO "workout_sheets" ("id", "tenantId", "clientId", "trainerId", "name", "status", "activatedAt", "version", "createdAt", "updatedAt")
     VALUES ($1, $2, $3, $4, 'Hipertrofia BDD', 'ACTIVE'::"SheetStatus", now() - make_interval(mins => $5), 1, now(), now())`,
    [sheetId, tenantId, clientId, trainerId, activatedMinutesAgo],
  );
  const workouts: SheetFixture['workouts'] = [];
  for (const [order, name] of ['Treino A', 'Treino B'].entries()) {
    const workoutId = randomUUID();
    await query(
      `INSERT INTO "workouts" ("id", "tenantId", "sheetId", "name", "order") VALUES ($1, $2, $3, $4, $5)`,
      [workoutId, tenantId, sheetId, name, order],
    );
    for (const [itemOrder, exerciseId] of exercises.entries()) {
      await query(
        `INSERT INTO "workout_exercises" ("id", "tenantId", "workoutId", "exerciseId", "order", "sets", "reps", "load", "restSeconds")
         VALUES (gen_random_uuid(), $1, $2, $3, $4, 3, '10', '20kg', 60)`,
        [tenantId, workoutId, exerciseId, itemOrder],
      );
    }
    workouts.push({ id: workoutId, name, exerciseIds: exercises });
  }
  return { id: sheetId, workouts };
}

/** Archives the sheet now (as the activation of a new sheet does). */
export async function archiveSheet(sheetId: string): Promise<void> {
  await query(
    `UPDATE "workout_sheets" SET "status" = 'ARCHIVED'::"SheetStatus", "archivedAt" = now(), "updatedAt" = now() WHERE "id" = $1`,
    [sheetId],
  );
}

export async function countSets(sessionId: string): Promise<number> {
  const rows = await query<{ count: string }>(
    `SELECT count(*)::text AS count FROM "set_logs" WHERE "sessionId" = $1`,
    [sessionId],
  );
  return Number(rows[0]?.count ?? 0);
}

export async function countSessions(clientId: string): Promise<number> {
  const rows = await query<{ count: string }>(
    `SELECT count(*)::text AS count FROM "training_sessions" WHERE "clientId" = $1`,
    [clientId],
  );
  return Number(rows[0]?.count ?? 0);
}

/** Creates the client with an active sheet for the logged-in trainer. */
export async function prepareClient(
  world: ApiWorld,
  name: string,
  modality: ClientModality,
): Promise<void> {
  const ids = await trainerIds(trainerCredentials().email);
  const clientId = await insertClient({
    tenantId: ids.tenantId,
    trainerId: ids.userId,
    name: `${name} BDD ${Date.now()}`,
    modality,
  });
  const state = stateOf(world);
  state.clientId = clientId;
  state.sheet = await insertActiveSheet(ids.tenantId, ids.userId, clientId);
}

/** Creates the CLIENT link, sets the PIN, unlocks, and accepts the consent (RN14, RN20). */
export async function openClientLink(world: ApiWorld): Promise<void> {
  const state = stateOf(world);
  const clientId = required(state.clientId, 'the client');
  const created = await world.request('POST', `/v1/clients/${clientId}/link`, {});
  if (created.status !== 201) throw new Error(`link create answered ${created.status}`);
  const url = (created.body as { url: string }).url;
  const token = url.split('/l/')[1];
  if (!token) throw new Error(`the link URL has no token: ${url}`);
  await world.request('PUT', `/v1/clients/${clientId}/pin`, { pin: PIN });
  world.expectStatus(204);
  const unlocked = await world.request(
    'POST',
    '/v1/link/unlock',
    { token, pin: PIN },
    { auth: false },
  );
  if (unlocked.status !== 200) throw new Error(`unlock answered ${unlocked.status}`);
  const body = unlocked.body as UnlockResponse;
  state.linkSession = body.sessionToken;
  if (body.consentRequired) {
    await linkRequest(world, 'POST', '/v1/link/consent', {
      accepted: true,
      termsVersion: process.env.BDD_TERMS_VERSION ?? '2026-10',
      healthDataConsent: true,
    });
    world.expectStatus(204);
  }
}

export function linkRequest(
  world: ApiWorld,
  method: string,
  path: string,
  body?: unknown,
  headers: Record<string, string> = {},
) {
  const session = required(stateOf(world).linkSession, 'the link session');
  return world.request(method, path, body, {
    auth: false,
    headers: { authorization: `Bearer ${session}`, ...headers },
  });
}

export function minutesAgo(minutes: number): string {
  return new Date(Date.now() - minutes * 60_000).toISOString();
}

export function sessionOf(world: ApiWorld): TrainingSession {
  const body = world.lastResponse?.body as TrainingSession | undefined;
  if (!body?.id) throw new Error(`the last answer is not a session: ${JSON.stringify(body)}`);
  return body;
}
