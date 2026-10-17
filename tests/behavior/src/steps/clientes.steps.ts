import { strict as assert } from 'node:assert';
import { Given, Then, When } from '@cucumber/cucumber';
import type {
  Client,
  ClientExport,
  ClientModality,
  ClientPage,
  Entitlement,
  ModalityChange,
  ProblemDetails,
} from '@personallife/contracts';
import {
  body,
  clientsState,
  createClient,
  createClientLink,
  listActiveClients,
  refreshClient,
  requireClient,
  setStatus,
  uniqueName,
  unlockLink,
} from '../support/clients.js';
import type { ApiWorld } from '../support/world.js';

// --- cadastro -------------------------------------------------------------

When(
  'cadastro o cliente {string} na modalidade {string}',
  async function (this: ApiWorld, name: string, modality: ClientModality) {
    const unique = uniqueName(name);
    const response = await this.request('POST', '/v1/clients', { name: unique, modality });
    if (response.status === 201)
      clientsState(this).clientsByName.set(name, response.body as Client);
  },
);

When('cadastro o cliente {string} sem modalidade', async function (this: ApiWorld, name: string) {
  await this.request('POST', '/v1/clients', { name: uniqueName(name) });
});

Given(
  'que existe o cliente {string} na modalidade {string}',
  async function (this: ApiWorld, name: string, modality: ClientModality) {
    await createClient(this, name, modality);
  },
);

Then('o cliente é criado com a modalidade {string}', function (this: ApiWorld, modality: string) {
  this.expectStatus(201);
  const client = body<Client>(this);
  assert.equal(client.modality, modality);
  assert.equal(client.status, 'ACTIVE');
});

Then('o cliente aparece na lista de clientes', async function (this: ApiWorld) {
  const created = body<Client>(this);
  const response = await this.request('GET', `/v1/clients?q=${encodeURIComponent(created.name)}`);
  this.expectStatus(200);
  const page = response.body as ClientPage;
  assert.ok(
    page.items.some((item) => item.id === created.id),
    `client ${created.id} is not in the list`,
  );
});

// `a resposta tem o status {int}` is defined in health.steps.ts.

Then('o erro aponta o campo {string}', function (this: ApiWorld, field: string) {
  const problem = body<ProblemDetails>(this);
  assert.equal(problem.code, 'VALIDATION_FAILED');
  assert.ok(
    (problem.errors ?? []).some((e) => e.path === field),
    `no error for ${field}: ${JSON.stringify(problem.errors)}`,
  );
});

// `o código do erro é {string}` is defined in common.steps.ts.

// --- lista ----------------------------------------------------------------

When('listo os clientes da modalidade {string}', async function (this: ApiWorld, modality: string) {
  await this.request('GET', `/v1/clients?modality=${modality}&limit=100`);
  this.expectStatus(200);
});

Then('a lista contém o cliente {string}', function (this: ApiWorld, name: string) {
  const client = requireClient(this, name);
  assert.ok(body<ClientPage>(this).items.some((item) => item.id === client.id));
});

Then('a lista não contém o cliente {string}', function (this: ApiWorld, name: string) {
  const client = requireClient(this, name);
  assert.ok(!body<ClientPage>(this).items.some((item) => item.id === client.id));
});

// --- modalidade -------------------------------------------------------------

When(
  'mudo a modalidade do cliente {string} para {string}',
  async function (this: ApiWorld, name: string, modality: ClientModality) {
    const client = requireClient(this, name);
    await this.request('PUT', `/v1/clients/${client.id}/modality`, { modality });
    this.expectStatus(200);
    clientsState(this).clientsByName.set(name, body<Client>(this));
  },
);

Then('o cliente fica na modalidade {string}', function (this: ApiWorld, modality: string) {
  assert.equal(body<Client>(this).modality, modality);
});

Then(
  'o histórico de modalidade do cliente {string} tem {int} registros',
  async function (this: ApiWorld, name: string, count: number) {
    const client = requireClient(this, name);
    await this.request('GET', `/v1/clients/${client.id}/modality-history`);
    this.expectStatus(200);
    assert.equal(body<ModalityChange[]>(this).length, count);
  },
);

Then(
  'o último registro do histórico vai de {string} para {string}',
  function (this: ApiWorld, from: string, to: string) {
    const [latest] = body<ModalityChange[]>(this);
    assert.ok(latest, 'the history is empty');
    assert.equal(latest.from, from);
    assert.equal(latest.to, to);
  },
);

// --- limite do plano -------------------------------------------------------------

Given('que o meu tenant está no plano {string}', async function (this: ApiWorld, plan: string) {
  const response = await this.request('GET', '/v1/auth/me');
  this.expectStatus(200);
  const me = response.body as { memberships: { tenantId: string | null; plan: string | null }[] };
  const membership = me.memberships.find((m) => m.plan !== null);
  assert.ok(membership, 'the trainer has no tenant membership');
  assert.equal(
    membership.plan,
    plan,
    `the BDD trainer must be on the ${plan} plan (a registered trainer starts on FREE)`,
  );
});

Given('que o meu tenant tem {int} clientes ativos', async function (this: ApiWorld, count: number) {
  // Previous runs leave clients behind: inactivate every active client, then create exactly `count`.
  for (const client of await listActiveClients(this)) {
    await setStatus(this, client, 'INACTIVE');
    this.expectStatus(200);
  }
  for (let i = 1; i <= count; i += 1) await createClient(this, `Ativo ${i}`, 'PRESENCIAL');
  assert.equal((await listActiveClients(this)).length, count);
});

Then('o erro informa o limite {int}', function (this: ApiWorld, limit: number) {
  const problem = body<ProblemDetails & { limit?: number }>(this);
  assert.equal(problem.limit, limit);
});

When('inativo um dos clientes ativos', async function (this: ApiWorld) {
  const [client] = await listActiveClients(this);
  assert.ok(client, 'no active client to inactivate');
  await setStatus(this, client, 'INACTIVE');
  this.expectStatus(200);
  clientsState(this).inactivated = body<Client>(this);
});

Then(
  'reativar o cliente inativado é recusado com {string}',
  async function (this: ApiWorld, code: string) {
    const client = clientsState(this).inactivated;
    assert.ok(client, 'no client was inactivated in this scenario');
    await setStatus(this, client, 'ACTIVE');
    this.expectStatus(409);
    assert.equal(body<ProblemDetails>(this).code, code);
  },
);

// --- direitos -------------------------------------------------------------

Then(
  'o cliente {string} tem o direito {string} {word}',
  async function (this: ApiWorld, name: string, feature: Entitlement, state: string) {
    const client = await refreshClient(this, name);
    assert.equal(client.entitlements[feature], state === 'ligado');
  },
);

When(
  'ligo o direito {string} do cliente {string}',
  async function (this: ApiWorld, feature: Entitlement, name: string) {
    const client = requireClient(this, name);
    await this.request('PUT', `/v1/clients/${client.id}/entitlements`, {
      entitlements: { [feature]: true },
    });
    this.expectStatus(200);
  },
);

When(
  'desligo o direito {string} do cliente {string}',
  async function (this: ApiWorld, feature: Entitlement, name: string) {
    const client = requireClient(this, name);
    await this.request('PUT', `/v1/clients/${client.id}/entitlements`, {
      entitlements: { [feature]: false },
    });
    this.expectStatus(200);
  },
);

Then(
  'a exportação LGPD do cliente {string} contém o cliente e o histórico de modalidade',
  async function (this: ApiWorld, name: string) {
    const client = requireClient(this, name);
    await this.request('GET', `/v1/clients/${client.id}/export`);
    this.expectStatus(200);
    const exported = body<ClientExport>(this);
    assert.equal(exported.client.id, client.id);
    assert.ok(exported.modalityHistory.length >= 1);
    assert.ok(Array.isArray(exported.consents));
  },
);

// --- PIN e exclusão LGPD ----------------------------------------------------

Given(
  'que existe o cliente {string} na modalidade {string} com o PIN {string}',
  async function (this: ApiWorld, name: string, modality: ClientModality, pin: string) {
    await createClient(this, name, modality, { pin });
  },
);

Given(
  'que o cliente {string} tem um link de cliente',
  async function (this: ApiWorld, name: string) {
    await createClientLink(this, name);
  },
);

Then('o cliente {string} tem PIN', async function (this: ApiWorld, name: string) {
  const client = await refreshClient(this, name);
  assert.equal(client.hasPin, true);
  assert.equal(client.pinLockedUntil, null);
});

When(
  'troco o PIN do cliente {string} para {string}',
  async function (this: ApiWorld, name: string, pin: string) {
    const client = requireClient(this, name);
    await this.request('PUT', `/v1/clients/${client.id}/pin`, { pin });
  },
);

Then(
  'o link do cliente {string} abre com o PIN {string}',
  async function (this: ApiWorld, name: string, pin: string) {
    await unlockLink(this, name, pin);
    this.expectStatus(200);
    assert.equal(typeof body<{ sessionToken?: unknown }>(this).sessionToken, 'string');
  },
);

Then(
  'o link do cliente {string} recusa o PIN {string}',
  async function (this: ApiWorld, name: string, pin: string) {
    await unlockLink(this, name, pin);
    this.expectStatus(401);
    assert.equal(body<ProblemDetails>(this).code, 'PIN_INVALID');
  },
);

When('excluo o cliente {string}', async function (this: ApiWorld, name: string) {
  const client = requireClient(this, name);
  await this.request('DELETE', `/v1/clients/${client.id}`);
});

Then('o cliente {string} não é encontrado', async function (this: ApiWorld, name: string) {
  const client = requireClient(this, name);
  await this.request('GET', `/v1/clients/${client.id}`);
  this.expectStatus(404);
  assert.equal(body<ProblemDetails>(this).code, 'NOT_FOUND');
  const list = await this.request('GET', `/v1/clients?q=${encodeURIComponent(client.name)}`);
  this.expectStatus(200);
  assert.ok(!(list.body as ClientPage).items.some((item) => item.id === client.id));
});

Then('o link do cliente {string} está revogado', async function (this: ApiWorld, name: string) {
  await unlockLink(this, name, '123456');
  this.expectStatus(410);
  assert.equal(body<ProblemDetails>(this).code, 'LINK_REVOKED');
});
