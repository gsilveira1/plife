// Steps of features/fichas: the active sheet rule (RN08, RN09, RN11) and the duplicate (RN12).
import { Given, Then, When } from '@cucumber/cucumber';
import assert from 'node:assert/strict';
import type { Sheet } from '@personallife/contracts';
import {
  activateSheet,
  createDraft,
  ensureClient,
  readSheet,
  sheetsContext,
  sheetsOfClient,
} from '../support/sheets-context.js';
import type { ApiWorld } from '../support/world.js';

Given(
  'que o cliente {string} tem a ficha {string} ativa',
  async function (this: ApiWorld, client: string, sheet: string) {
    await createDraft(this, client, sheet);
    await activateSheet(this, sheet);
    this.expectStatus(200);
  },
);

Given(
  'que o cliente {string} tem a ficha {string} em rascunho',
  async function (this: ApiWorld, client: string, sheet: string) {
    await createDraft(this, client, sheet);
  },
);

Given('que o cliente {string} existe', async function (this: ApiWorld, client: string) {
  await ensureClient(this, client);
});

When(
  'o treinador ativa a ficha {string} para {string}',
  async function (this: ApiWorld, sheet: string, client: string) {
    const stored =
      sheetsContext(this).sheets.get(sheet) ?? (await createDraft(this, client, sheet));
    const owner = await ensureClient(this, client);
    assert.equal(stored.clientId, owner.id, `the sheet "${sheet}" belongs to another client`);
    await activateSheet(this, sheet);
  },
);

When(
  'o treinador duplica a ficha {string} para {string}',
  async function (this: ApiWorld, sheet: string, client: string) {
    const source = sheetsContext(this).sheets.get(sheet);
    if (!source) throw new Error(`unknown sheet "${sheet}" in this scenario`);
    const target = await ensureClient(this, client);
    const response = await this.request(
      'POST',
      `/v1/sheets/${source.id}/duplicate?clientId=${target.id}`,
    );
    if (response.status === 201)
      sheetsContext(this).sheets.set(`${sheet} (cópia)`, response.body as Sheet);
  },
);

When('o treinador tenta alterar a ficha {string}', async function (this: ApiWorld, sheet: string) {
  const current = await readSheet(this, sheet);
  await this.request('PUT', `/v1/sheets/${current.id}`, {
    name: `${current.name} editada`,
    version: current.version,
    workouts: current.workouts.map((w) => ({
      id: w.id,
      name: w.name,
      order: w.order,
      items: w.items.map((i) => ({
        id: i.id,
        exerciseId: i.exerciseId,
        order: i.order,
        sets: i.sets,
        reps: i.reps,
      })),
    })),
  });
});

Then('a ficha {string} fica ativa', async function (this: ApiWorld, sheet: string) {
  this.expectStatus(200);
  const current = await readSheet(this, sheet);
  assert.equal(current.status, 'ACTIVE');
  assert.ok(current.activatedAt, 'activatedAt must be set');
});

Then(
  'a ficha {string} fica arquivada no histórico',
  async function (this: ApiWorld, sheet: string) {
    const current = await readSheet(this, sheet);
    assert.equal(current.status, 'ARCHIVED');
    assert.ok(current.archivedAt, 'archivedAt must be set');
    const stored = sheetsContext(this).sheets.get(sheet)!;
    const client = [...sheetsContext(this).clients.values()].find((c) => c.id === stored.clientId)!;
    const history = await sheetsOfClient(this, client.name, 'ARCHIVED');
    assert.ok(
      history.items.some((s) => s.id === current.id),
      `the sheet "${sheet}" must be in the archived history of the client`,
    );
  },
);

Then(
  'o cliente {string} tem exatamente uma ficha ativa',
  async function (this: ApiWorld, client: string) {
    const active = await sheetsOfClient(this, client, 'ACTIVE');
    assert.equal(active.items.length, 1);
  },
);

Then(
  'a cópia de {string} nasce como rascunho para {string}',
  async function (this: ApiWorld, sheet: string, client: string) {
    this.expectStatus(201);
    const copy = sheetsContext(this).sheets.get(`${sheet} (cópia)`)!;
    const source = sheetsContext(this).sheets.get(sheet)!;
    const target = await ensureClient(this, client);
    assert.equal(copy.status, 'DRAFT');
    assert.equal(copy.clientId, target.id);
    assert.equal(copy.copiedFromId, source.id);
    assert.equal(copy.workouts.length, source.workouts.length);
    assert.notEqual(copy.id, source.id);
    assert.notEqual(copy.workouts[0]?.id, source.workouts[0]?.id);
  },
);

Then('a ficha {string} continua como estava', async function (this: ApiWorld, sheet: string) {
  const stored = sheetsContext(this).sheets.get(sheet)!;
  const current = await readSheet(this, sheet);
  assert.equal(current.status, stored.status);
  assert.equal(current.version, stored.version);
  assert.equal(current.name, stored.name);
});

Then('a alteração é recusada como somente leitura', function (this: ApiWorld) {
  this.expectStatus(409);
  const body = this.lastResponse?.body as { code?: string };
  assert.equal(body.code, 'SHEET_READ_ONLY');
});
