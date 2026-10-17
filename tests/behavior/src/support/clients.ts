/**
 * Helpers of the clients features. They extend the World without a change of `world.ts`:
 * the steps keep the created clients by name in `clientsByName` on the World instance.
 */
import type { Client, ClientModality, ClientPage, ClientSummary } from '@personallife/contracts';
import type { ApiWorld } from './world.js';

export interface ClientsState {
  clientsByName: Map<string, Client>;
  /** Client inactivated by the plan limit scenario. */
  inactivated?: Client;
}

export function clientsState(world: ApiWorld): ClientsState {
  const holder = world as ApiWorld & { clients?: ClientsState };
  holder.clients ??= { clientsByName: new Map() };
  return holder.clients;
}

export function body<T>(world: ApiWorld): T {
  if (!world.lastResponse) throw new Error('no request was made in this scenario');
  return world.lastResponse.body as T;
}

/** A unique name for each run, so the scenarios do not collide with the data of previous runs. */
export function uniqueName(name: string): string {
  return `${name} ${Date.now().toString(36)}`;
}

export async function createClient(
  world: ApiWorld,
  name: string,
  modality: ClientModality,
): Promise<Client> {
  const unique = uniqueName(name);
  const response = await world.request('POST', '/v1/clients', { name: unique, modality });
  if (response.status !== 201) {
    throw new Error(`client creation failed: ${response.status} ${JSON.stringify(response.body)}`);
  }
  const client = response.body as Client;
  clientsState(world).clientsByName.set(name, client);
  return client;
}

export function requireClient(world: ApiWorld, name: string): Client {
  const client = clientsState(world).clientsByName.get(name);
  if (!client) throw new Error(`the scenario did not create the client "${name}"`);
  return client;
}

export async function refreshClient(world: ApiWorld, name: string): Promise<Client> {
  const known = requireClient(world, name);
  const response = await world.request('GET', `/v1/clients/${known.id}`);
  world.expectStatus(200);
  const client = response.body as Client;
  clientsState(world).clientsByName.set(name, client);
  return client;
}

/** Every active client of the trainer, through the cursor pages. */
export async function listActiveClients(world: ApiWorld): Promise<ClientSummary[]> {
  const items: ClientSummary[] = [];
  let cursor: string | null = null;
  do {
    const query: string = `/v1/clients?status=ACTIVE&limit=100${cursor ? `&cursor=${encodeURIComponent(cursor)}` : ''}`;
    const response = await world.request('GET', query);
    world.expectStatus(200);
    const page = response.body as ClientPage;
    items.push(...page.items);
    cursor = page.nextCursor;
  } while (cursor);
  return items;
}

/** Changes the status with the current `version` of the client (optimistic concurrency). */
export async function setStatus(
  world: ApiWorld,
  client: Pick<Client, 'id'>,
  status: 'ACTIVE' | 'INACTIVE',
): Promise<void> {
  const current = await world.request('GET', `/v1/clients/${client.id}`);
  world.expectStatus(200);
  const { version } = current.body as Client;
  await world.request('PUT', `/v1/clients/${client.id}`, { status, version });
}
