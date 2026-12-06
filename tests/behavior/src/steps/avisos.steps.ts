import { strict as assert } from 'node:assert';
import { randomUUID } from 'node:crypto';
import { Given, Then, When } from '@cucumber/cucumber';
import type { NoticeCountDto, NoticeDto, NoticeListDto, NoticeType } from '@personallife/contracts';
import { query, trainerIds } from '../support/db.js';
import { trainerCredentials, type ApiWorld } from '../support/world.js';

/**
 * Notices plan, step 2. No flow of step 2 raises a notice, so the steps insert the notice rows directly
 * in the database (`BDD_DATABASE_URL`). Each scenario first deletes the notices of the BDD trainer.
 */
interface AvisosState {
  userId?: string;
  tenantId?: string;
  /** The id of each inserted notice, by type. */
  ids: Partial<Record<NoticeType, string>>;
  /** The order of the inserts: each insert gets a later `updatedAt`. */
  inserted: number;
}

const states = new WeakMap<ApiWorld, AvisosState>();

function stateOf(world: ApiWorld): AvisosState {
  let state = states.get(world);
  if (!state) {
    state = { ids: {}, inserted: 0 };
    states.set(world, state);
  }
  return state;
}

async function owner(world: ApiWorld): Promise<{ userId: string; tenantId: string }> {
  const state = stateOf(world);
  if (!state.userId || !state.tenantId) {
    const ids = await trainerIds(trainerCredentials().email);
    state.userId = ids.userId;
    state.tenantId = ids.tenantId;
  }
  return { userId: state.userId, tenantId: state.tenantId };
}

function idOf(world: ApiWorld, type: string): string {
  const id = stateOf(world).ids[type as NoticeType];
  if (!id) throw new Error(`no notice of type ${type} was inserted in this scenario`);
  return id;
}

function listed(world: ApiWorld): NoticeDto[] {
  return (world.lastResponse?.body as NoticeListDto | undefined)?.items ?? [];
}

Given('que não tenho avisos', async function (this: ApiWorld) {
  const { userId } = await owner(this);
  await query(`DELETE FROM "notices" WHERE "userId" = $1`, [userId]);
});

/** Inserts a notice of the BDD trainer. Each insert gets a later `updatedAt` than the one before. */
async function insertNotice(
  world: ApiWorld,
  type: string,
  subjectKey: string,
  resolved: boolean,
): Promise<void> {
  const { userId, tenantId } = await owner(world);
  const state = stateOf(world);
  state.inserted += 1;
  const rows = await query<{ id: string }>(
    `INSERT INTO "notices" ("id", "tenantId", "userId", "type", "subjectKey", "resolvedAt",
                            "createdAt", "updatedAt")
     VALUES ($1, $2, $3, $4::"NoticeType", $5, $6, now(),
             now() - interval '1 hour' + make_interval(secs => $7))
     RETURNING "id"`,
    [
      randomUUID(),
      tenantId,
      userId,
      type,
      subjectKey,
      resolved ? new Date() : null,
      state.inserted,
    ],
  );
  state.ids[type as NoticeType] = rows[0]!.id;
}

Given(
  'que tenho um aviso {string} com a chave {string} não lido',
  async function (this: ApiWorld, type: string, subjectKey: string) {
    await insertNotice(this, type, subjectKey, false);
  },
);

Given(
  'que tenho um aviso {string} com a chave {string} resolvido',
  async function (this: ApiWorld, type: string, subjectKey: string) {
    await insertNotice(this, type, subjectKey, true);
  },
);

When('eu consulto a contagem de avisos', async function (this: ApiWorld) {
  await this.request('GET', '/v1/notices/count');
});

Then('a contagem de avisos não lidos é {int}', async function (this: ApiWorld, expected: number) {
  const response = await this.request('GET', '/v1/notices/count');
  assert.equal(response.status, 200);
  assert.equal((response.body as NoticeCountDto).unread, expected);
});

When('eu listo os avisos da aba {string}', async function (this: ApiWorld, tab: string) {
  await this.request('GET', `/v1/notices?tab=${encodeURIComponent(tab)}`);
});

Then('a lista de avisos tem {string}, nesta ordem', function (this: ApiWorld, expected: string) {
  const types = listed(this).map((notice) => notice.type);
  assert.deepEqual(
    types,
    expected.split(',').map((type) => type.trim()),
  );
});

Then('o aviso {string} da lista é urgente', function (this: ApiWorld, type: string) {
  assert.equal(listed(this).find((notice) => notice.type === type)?.urgent, true);
});

Then('o aviso {string} da lista não é urgente', function (this: ApiWorld, type: string) {
  assert.equal(listed(this).find((notice) => notice.type === type)?.urgent, false);
});

When('eu marco como lido o aviso {string}', async function (this: ApiWorld, type: string) {
  await this.request('POST', `/v1/notices/${idOf(this, type)}/read`);
});

When('eu marco como lido um aviso que não existe', async function (this: ApiWorld) {
  await this.request('POST', `/v1/notices/${randomUUID()}/read`);
});

When('eu marco todos os avisos como lidos', async function (this: ApiWorld) {
  await this.request('POST', '/v1/notices/read-all');
});
