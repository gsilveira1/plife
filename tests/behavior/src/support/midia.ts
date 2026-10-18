/**
 * Data and state of the exercise media steps (features/exercicios/midia-do-exercicio.feature, patch 1).
 * The platform exercise and the platform media go directly into the database (BDD_DATABASE_URL), because
 * the admin console needs MFA and the media worker is another slice. The trainer media uses the API.
 */
import { randomUUID } from 'node:crypto';
import { insertClient, query, trainerIds } from './db.js';
import { insertSheetWith, stateOf } from './treinos.js';
import { trainerCredentials, type ApiWorld } from './world.js';

/** A fixed content hash: the public keys need the shape `ex/{sha256}/{variant}.webp`. */
const SHA = 'c'.repeat(64);

interface MidiaState {
  exercises: Map<string, string>;
}

const states = new WeakMap<ApiWorld, MidiaState>();

function midiaOf(world: ApiWorld): MidiaState {
  let state = states.get(world);
  if (!state) {
    state = { exercises: new Map() };
    states.set(world, state);
  }
  return state;
}

/** The id of the exercise of the scenario with this step name. */
export function exerciseIdOf(world: ApiWorld, name: string): string {
  const id = midiaOf(world).exercises.get(name);
  if (!id) throw new Error(`the exercise "${name}" was not prepared in this scenario`);
  return id;
}

/** A new platform exercise for each scenario, so the media of one run never changes another run. */
async function insertPlatformExercise(name: string): Promise<string> {
  const rows = await query<{ id: string }>(
    `INSERT INTO "exercises" ("id", "tenantId", "name", "primaryMuscles", "secondaryMuscles", "instructions", "createdAt", "updatedAt")
     VALUES (gen_random_uuid(), NULL, $1, '{}', '{}', '{}', now(), now()) RETURNING "id"`,
    [`${name} BDD ${Date.now()}`],
  );
  return rows[0]!.id;
}

/** Creates the platform exercise, the client, and an ACTIVE sheet with that exercise. */
export async function prepareSheetWithPlatformExercise(
  world: ApiWorld,
  name: string,
): Promise<void> {
  const exerciseId = await insertPlatformExercise(name);
  midiaOf(world).exercises.set(name, exerciseId);
  const ids = await trainerIds(trainerCredentials().email);
  const clientId = await insertClient({
    tenantId: ids.tenantId,
    trainerId: ids.userId,
    name: `Aluno da mídia BDD ${Date.now()}`,
    modality: 'PRESENCIAL',
  });
  const state = stateOf(world);
  state.clientId = clientId;
  state.sheet = await insertSheetWith(ids.tenantId, ids.userId, clientId, [exerciseId]);
}

/** A READY platform image (as the media worker leaves it) on the exercise. Returns its id. */
export async function insertPlatformImage(exerciseId: string): Promise<string> {
  const id = randomUUID();
  const variants = {
    thumb: { key: `ex/${SHA}/thumb.webp`, width: 320, height: 320, bytes: 1000 },
    full: { key: `ex/${SHA}/full.webp`, width: 512, height: 512, bytes: 4000 },
  };
  await query(
    `INSERT INTO "exercise_media" ("id", "tenantId", "exerciseId", "kind", "status", "position", "sha256", "variants", "bytes", "caption", "attribution", "processedAt", "updatedAt")
     VALUES ($1, NULL, $2, 'IMAGE', 'READY', 0, $3, $4::jsonb, 5000, 'Posição inicial', 'Exercise data by RepDB (repdb.co)', now(), now())`,
    [id, exerciseId, SHA, JSON.stringify(variants)],
  );
  return id;
}

/** Registers a second trainer (another tenant) and returns the access token. */
export async function registerOtherTrainer(world: ApiWorld): Promise<string> {
  const response = await world.request(
    'POST',
    '/v1/auth/register',
    {
      name: 'Outro treinador BDD',
      email: `outro-treinador-${Date.now()}-${randomUUID().slice(0, 8)}@personallife.test`,
      password: 'Outro-treinador-senha-1',
      acceptedTermsVersion: process.env.BDD_TERMS_VERSION ?? '2026-10',
    },
    { auth: false },
  );
  if (response.status !== 201) {
    throw new Error(`register answered ${response.status}: ${JSON.stringify(response.body)}`);
  }
  return (response.body as { accessToken: string }).accessToken;
}
