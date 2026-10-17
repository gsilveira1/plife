/**
 * Scenario state of the sheet and exercise features, kept outside `ApiWorld` (the World stays as is).
 * The helpers call the real sheet and exercise endpoints. Only the client row comes from the database.
 */
import type { Exercise, ExercisePage, Sheet, SheetPage } from '@personallife/contracts';
import { insertClient, trainerIds } from './db.js';
import { trainerCredentials, type ApiWorld } from './world.js';

/** The client of a scenario: the id of the database row and the name of the step. */
export interface ClientRef {
  id: string;
  name: string;
}

export interface SheetsContext {
  clients: Map<string, ClientRef>;
  sheets: Map<string, Sheet>;
  exercises: Map<string, Exercise>;
}

const contexts = new WeakMap<ApiWorld, SheetsContext>();

export function sheetsContext(world: ApiWorld): SheetsContext {
  let context = contexts.get(world);
  if (!context) {
    context = { clients: new Map(), sheets: new Map(), exercises: new Map() };
    contexts.set(world, context);
  }
  return context;
}

function fail(world: ApiWorld, what: string): never {
  const response = world.lastResponse;
  throw new Error(
    `${what} failed with status ${response?.status}: ${JSON.stringify(response?.body)}`,
  );
}

/**
 * Creates the client row once per scenario. The clients CRUD belongs to another slice, so the row goes
 * directly into the database (see `support/db.ts`), as in the anamnesis steps.
 */
export async function ensureClient(world: ApiWorld, name: string): Promise<ClientRef> {
  const context = sheetsContext(world);
  const cached = context.clients.get(name);
  if (cached) return cached;
  const { userId, tenantId } = await trainerIds(trainerCredentials().email);
  const id = await insertClient({ tenantId, trainerId: userId, name, modality: 'PRESENCIAL' });
  const client = { id, name };
  context.clients.set(name, client);
  return client;
}

/** First active exercise of the library, for the sheet items. */
export async function anyExercise(world: ApiWorld): Promise<Exercise> {
  const response = await world.request('GET', '/v1/exercises?limit=1&scope=platform');
  if (response.status !== 200) fail(world, 'list exercises');
  const page = response.body as ExercisePage;
  const exercise = page.items[0];
  if (!exercise) throw new Error('the exercise library is empty: run the exercises seed');
  return exercise;
}

/** Creates a DRAFT with one workout and one exercise (RN10) and remembers it by name. */
export async function createDraft(
  world: ApiWorld,
  clientName: string,
  sheetName: string,
): Promise<Sheet> {
  const client = await ensureClient(world, clientName);
  const exercise = await anyExercise(world);
  const response = await world.request('POST', `/v1/clients/${client.id}/sheets`, {
    name: sheetName,
    workouts: [
      {
        name: 'Treino A',
        order: 0,
        items: [{ exerciseId: exercise.id, order: 0, sets: 3, reps: '10' }],
      },
    ],
  });
  if (response.status !== 201) fail(world, `create sheet "${sheetName}"`);
  const sheet = response.body as Sheet;
  sheetsContext(world).sheets.set(sheetName, sheet);
  return sheet;
}

export async function activateSheet(world: ApiWorld, sheetName: string): Promise<void> {
  const sheet = sheetsContext(world).sheets.get(sheetName);
  if (!sheet) throw new Error(`unknown sheet "${sheetName}" in this scenario`);
  const response = await world.request('POST', `/v1/sheets/${sheet.id}/activate`);
  if (response.status === 200) sheetsContext(world).sheets.set(sheetName, response.body as Sheet);
}

export async function readSheet(world: ApiWorld, sheetName: string): Promise<Sheet> {
  const sheet = sheetsContext(world).sheets.get(sheetName);
  if (!sheet) throw new Error(`unknown sheet "${sheetName}" in this scenario`);
  const response = await world.request('GET', `/v1/sheets/${sheet.id}`);
  if (response.status !== 200) fail(world, `read sheet "${sheetName}"`);
  return response.body as Sheet;
}

export async function sheetsOfClient(
  world: ApiWorld,
  clientName: string,
  status?: string,
): Promise<SheetPage> {
  const client = await ensureClient(world, clientName);
  const query = status ? `?status=${status}` : '';
  const response = await world.request('GET', `/v1/clients/${client.id}/sheets${query}`);
  if (response.status !== 200) fail(world, `list sheets of "${clientName}"`);
  return response.body as SheetPage;
}
