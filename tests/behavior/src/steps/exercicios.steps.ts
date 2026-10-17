// Steps of features/exercicios: the exercise library (section 8.3), platform rows plus tenant rows.
import { Given, Then, When } from '@cucumber/cucumber';
import assert from 'node:assert/strict';
import type { Exercise, ExercisePage } from '@personallife/contracts';
import { sheetsContext } from '../support/sheets-context.js';
import type { ApiWorld } from '../support/world.js';

const page = (world: ApiWorld): ExercisePage => {
  world.expectStatus(200);
  return world.lastResponse!.body as ExercisePage;
};

/** Items of the last search, from all the pages: the full library has hundreds of rows. */
const searches = new WeakMap<ApiWorld, Exercise[]>();

async function searchAll(world: ApiWorld, query: string): Promise<void> {
  const items: Exercise[] = [];
  let cursor: string | null = null;
  for (let pageCount = 0; pageCount < 50; pageCount += 1) {
    const suffix = cursor ? `&cursor=${encodeURIComponent(cursor)}` : '';
    await world.request('GET', `/v1/exercises?${query}&limit=100${suffix}`);
    const current = page(world);
    items.push(...current.items);
    cursor = current.nextCursor;
    if (!cursor) {
      searches.set(world, items);
      return;
    }
  }
  throw new Error(`the search "${query}" has more than 50 pages`);
}

const found = (world: ApiWorld): Exercise[] => {
  const items = searches.get(world);
  if (!items) throw new Error('no exercise search was made in this scenario');
  return items;
};

Given('que a biblioteca padrão de exercícios está carregada', async function (this: ApiWorld) {
  await this.request('GET', '/v1/exercises?scope=platform&limit=1');
  assert.ok(page(this).items.length > 0, 'the platform library is empty: run the exercises seed');
});

Given('que o treinador criou o exercício {string}', async function (this: ApiWorld, name: string) {
  const unique = `${name} ${Date.now()}`;
  const response = await this.request('POST', '/v1/exercises', {
    name: unique,
    category: 'STRENGTH',
    primaryMuscles: ['QUADRICEPS'],
  });
  this.expectStatus(201);
  sheetsContext(this).exercises.set(name, response.body as Exercise);
});

When('o treinador busca exercícios por {string}', async function (this: ApiWorld, q: string) {
  await searchAll(this, `q=${encodeURIComponent(q)}`);
});

When(
  'o treinador busca exercícios por {string} somente entre os seus',
  async function (this: ApiWorld, q: string) {
    await searchAll(this, `q=${encodeURIComponent(q)}&scope=tenant`);
  },
);

When(
  'o treinador tenta alterar o exercício da biblioteca {string}',
  async function (this: ApiWorld, q: string) {
    await this.request('GET', `/v1/exercises?q=${encodeURIComponent(q)}&scope=platform&limit=1`);
    const target = page(this).items[0];
    assert.ok(target, `no platform exercise matches "${q}"`);
    await this.request('PUT', `/v1/exercises/${target.id}`, { name: 'Renomeado' });
  },
);

Then('a resposta contém exercícios da biblioteca', function (this: ApiWorld) {
  assert.ok(found(this).some((e) => e.tenantId === null));
});

Then('a resposta contém o exercício {string}', function (this: ApiWorld, name: string) {
  const created = sheetsContext(this).exercises.get(name);
  const expected = created?.name ?? name;
  assert.ok(
    found(this).some((e) => e.name === expected),
    `expected "${expected}" in the ${found(this).length} items of the search`,
  );
});

Then('a resposta não contém exercícios da biblioteca', function (this: ApiWorld) {
  assert.ok(found(this).every((e) => e.tenantId !== null));
});

Then(
  'todos os exercícios da resposta contêm {string} no nome',
  function (this: ApiWorld, q: string) {
    const items = found(this);
    assert.ok(items.length > 0, 'the search returned no exercise');
    for (const e of items) assert.ok(e.name.toLowerCase().includes(q.toLowerCase()), e.name);
  },
);

Then('a alteração é recusada porque a biblioteca é da plataforma', function (this: ApiWorld) {
  this.expectStatus(403);
});
