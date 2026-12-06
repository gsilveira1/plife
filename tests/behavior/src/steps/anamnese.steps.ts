import { Given, Then, When } from '@cucumber/cucumber';
import type {
  AnamnesisDetail,
  AnamnesisRequestCreated,
  LinkAnamnesisView,
  NoticeListDto,
  UnlockResponse,
} from '@personallife/contracts';
import {
  anamnesisStatus,
  clientMedicalAlert,
  countAuditRows,
  insertClient,
  query,
  trainerIds,
} from '../support/db.js';
import { trainerCredentials, type ApiWorld } from '../support/world.js';

interface AnamneseState {
  clients: Record<string, string>;
  created?: AnamnesisRequestCreated;
  previousId?: string;
  linkSession?: string;
}

const state = new WeakMap<ApiWorld, AnamneseState>();

function stateOf(world: ApiWorld): AnamneseState {
  let s = state.get(world);
  if (!s) {
    s = { clients: {} };
    state.set(world, s);
  }
  return s;
}

function clientIdOf(world: ApiWorld, name: string): string {
  const id = stateOf(world).clients[name];
  if (!id) throw new Error(`client "${name}" was not created in this scenario`);
  return id;
}

function createdOf(world: ApiWorld): AnamnesisRequestCreated {
  const created = stateOf(world).created;
  if (!created) throw new Error('no anamnesis was requested in this scenario');
  return created;
}

function tokenOf(url: string): string {
  const token = url.split('/l/')[1];
  if (!token) throw new Error(`the link URL has no token: ${url}`);
  return token;
}

/** A complete set of answers for the platform template (section 8.4). */
function answersFor(
  modality: 'PRESENCIAL' | 'CONSULTORIA' | 'HIBRIDO',
  overrides: Record<string, unknown> = {},
): Record<string, unknown> {
  const answers: Record<string, unknown> = {};
  for (const id of [
    'parq.heart',
    'parq.chest_pain',
    'parq.balance',
    'parq.chronic',
    'parq.medication',
    'parq.joint',
    'parq.supervision',
  ])
    answers[id] = false;
  Object.assign(answers, {
    'health.pain': false,
    'goals.primary': 'fat_loss',
    'goals.experience': 'beginner',
    'routine.sleep_hours': 7,
    'routine.activity': 'light',
    'routine.days_per_week': 3,
  });
  if (modality !== 'PRESENCIAL') answers['remote.place'] = ['home'];
  return { ...answers, ...overrides };
}

async function requestAnamnesis(world: ApiWorld, name: string): Promise<void> {
  const s = stateOf(world);
  s.previousId = s.created?.anamnesis.id;
  const response = await world.request(
    'POST',
    `/v1/clients/${clientIdOf(world, name)}/anamneses`,
    {},
  );
  if (response.status === 201) s.created = response.body as AnamnesisRequestCreated;
}

async function submitAnswers(
  world: ApiWorld,
  overrides: Record<string, unknown> = {},
): Promise<void> {
  const s = stateOf(world);
  if (!s.linkSession) throw new Error('the client did not open the link in this scenario');
  const modality = createdOf(world).anamnesis.modalityAtRequest;
  await world.request(
    'POST',
    '/v1/link/anamnesis',
    { answers: answersFor(modality, overrides) },
    { auth: false, headers: { authorization: `Bearer ${s.linkSession}` } },
  );
}

Given(
  'que existe o cliente {string} com PIN {string} e modalidade {string}',
  async function (this: ApiWorld, name: string, pin: string, modality: string) {
    const ids = await trainerIds(trainerCredentials().email);
    const clientId = await insertClient({
      tenantId: ids.tenantId,
      trainerId: ids.userId,
      name: `${name} BDD ${Date.now()}`,
      modality: modality as 'PRESENCIAL' | 'CONSULTORIA' | 'HIBRIDO',
    });
    stateOf(this).clients[name] = clientId;
    await this.request('PUT', `/v1/clients/${clientId}/pin`, { pin });
    this.expectStatus(204);
  },
);

When('o treinador solicita a anamnese de {string}', async function (this: ApiWorld, name: string) {
  await requestAnamnesis(this, name);
});

Given(
  'que o treinador solicitou a anamnese de {string}',
  async function (this: ApiWorld, name: string) {
    await requestAnamnesis(this, name);
    this.expectStatus(201);
  },
);

Then('a resposta contém um pedido de anamnese pendente', function (this: ApiWorld) {
  const created = createdOf(this);
  if (created.anamnesis.status !== 'PENDING')
    throw new Error(`expected PENDING, got ${created.anamnesis.status}`);
  if (created.anamnesis.linkId !== created.link.id)
    throw new Error('the request is not bound to its link');
});

Then('a resposta contém um link de anamnese válido por 7 dias', function (this: ApiWorld) {
  const created = createdOf(this);
  if (!/\/l\/[A-Za-z0-9_-]{43}$/.test(created.link.url))
    throw new Error(`unexpected link URL: ${created.link.url}`);
  const days =
    (Date.parse(created.link.expiresAt) - Date.parse(created.anamnesis.requestedAt)) / 86_400_000;
  if (Math.abs(days - 7) > 0.01) throw new Error(`the link expires in ${days} days, expected 7`);
});

Given(
  'que o cliente abriu o link com o PIN {string} e aceitou o consentimento',
  async function (this: ApiWorld, pin: string) {
    const created = createdOf(this);
    const unlock = await this.request(
      'POST',
      '/v1/link/unlock',
      { token: tokenOf(created.link.url), pin },
      { auth: false },
    );
    this.expectStatus(200);
    const session = (unlock.body as UnlockResponse).sessionToken;
    stateOf(this).linkSession = session;
    await this.request(
      'POST',
      '/v1/link/consent',
      {
        accepted: true,
        termsVersion: process.env.BDD_TERMS_VERSION ?? '2026-10',
        healthDataConsent: true,
      },
      { auth: false, headers: { authorization: `Bearer ${session}` } },
    );
    this.expectStatus(204);
  },
);

When('o cliente envia as respostas da anamnese', async function (this: ApiWorld) {
  await submitAnswers(this);
});

When('o cliente envia as respostas da anamnese novamente', async function (this: ApiWorld) {
  await submitAnswers(this);
});

Given('que o cliente enviou as respostas da anamnese', async function (this: ApiWorld) {
  await submitAnswers(this);
  this.expectStatus(200);
});

When(
  'o cliente responde {string} à pergunta {string} e envia a anamnese',
  async function (this: ApiWorld, answer: string, questionId: string) {
    await submitAnswers(this, {
      [questionId]: answer === 'sim',
      [`${questionId}.details`]: answer === 'sim' ? 'Informado no BDD' : undefined,
    });
  },
);

Then('a anamnese fica com o status {string}', async function (this: ApiWorld, status: string) {
  const actual = await anamnesisStatus(createdOf(this).anamnesis.id);
  if (actual !== status) throw new Error(`expected status ${status}, got ${actual}`);
});

Then(
  'o pedido anterior fica com o status {string}',
  async function (this: ApiWorld, status: string) {
    const previousId = stateOf(this).previousId;
    if (!previousId) throw new Error('no previous request in this scenario');
    const actual = await anamnesisStatus(previousId);
    if (actual !== status) throw new Error(`expected status ${status}, got ${actual}`);
  },
);

When('o treinador lê a anamnese de {string}', async function (this: ApiWorld, _name: string) {
  await this.request('GET', `/v1/anamneses/${createdOf(this).anamnesis.id}`);
});

Then('a resposta contém as respostas descriptografadas', function (this: ApiWorld) {
  const detail = this.lastResponse?.body as AnamnesisDetail;
  if (!detail.answers || detail.answers['goals.primary'] !== 'fat_loss')
    throw new Error(`answers are missing: ${JSON.stringify(detail.answers)}`);
});

Then(
  'existe um registro de auditoria {string} para essa anamnese',
  async function (this: ApiWorld, action: string) {
    const count = await countAuditRows(action, createdOf(this).anamnesis.id);
    if (count < 1) throw new Error(`no audit row ${action} for the anamnesis`);
  },
);

Then('a anamnese fica com alerta de liberação médica', function (this: ApiWorld) {
  const view = this.lastResponse?.body as LinkAnamnesisView;
  if (view.status !== 'SUBMITTED') throw new Error(`expected SUBMITTED, got ${view.status}`);
  return expectAlert(this, true);
});

Then('a anamnese fica sem alerta de liberação médica', function (this: ApiWorld) {
  return expectAlert(this, false);
});

async function expectAlert(world: ApiWorld, expected: boolean): Promise<void> {
  const detail = await world.request('GET', `/v1/anamneses/${createdOf(world).anamnesis.id}`);
  world.expectStatus(200);
  const actual = (detail.body as AnamnesisDetail).medicalClearanceAlert;
  if (actual !== expected)
    throw new Error(`expected medicalClearanceAlert ${expected}, got ${actual}`);
}

Then(
  'o cliente {string} fica com alerta de liberação médica',
  async function (this: ApiWorld, name: string) {
    const alert = await clientMedicalAlert(clientIdOf(this, name));
    if (alert !== true) throw new Error(`expected the client alert to be true, got ${alert}`);
  },
);

Then(
  'o cliente {string} fica sem alerta de liberação médica',
  async function (this: ApiWorld, name: string) {
    const alert = await clientMedicalAlert(clientIdOf(this, name));
    if (alert !== false) throw new Error(`expected the client alert to be false, got ${alert}`);
  },
);

// ---------------------------------------------------------------------------
// Notices of the anamnesis (notices plan, step 4)
// ---------------------------------------------------------------------------

/**
 * The unread notices of `type` of the trainer for one anamnesis, from `GET /v1/notices`. The check keeps
 * the last response of the scenario, so a later step can still read it.
 */
async function unreadNoticesOf(
  world: ApiWorld,
  type: string,
  anamnesisId: string,
): Promise<number> {
  const previous = world.lastResponse;
  const response = await world.request('GET', '/v1/notices?tab=unread&limit=100');
  world.expectStatus(200);
  world.lastResponse = previous;
  return (response.body as NoticeListDto).items.filter(
    (notice) => notice.type === type && notice.anamnesisId === anamnesisId,
  ).length;
}

function expectNoticeCount(actual: number, expected: number, type: string): void {
  if (actual !== expected)
    throw new Error(`expected ${expected} unread notice(s) of type ${type}, got ${actual}`);
}

Then(
  'o treinador tem {int} aviso(s) não lido(s) do tipo {string} desta anamnese',
  async function (this: ApiWorld, expected: number, type: string) {
    const actual = await unreadNoticesOf(this, type, createdOf(this).anamnesis.id);
    expectNoticeCount(actual, expected, type);
  },
);

Then(
  'o treinador tem {int} aviso(s) não lido(s) do tipo {string} do pedido anterior',
  async function (this: ApiWorld, expected: number, type: string) {
    const previousId = stateOf(this).previousId;
    if (!previousId) throw new Error('no previous request in this scenario');
    expectNoticeCount(await unreadNoticesOf(this, type, previousId), expected, type);
  },
);

/** The expiry needs 7 days: the step moves `expiresAt` of the request to the past in the database. */
Given('que o pedido de anamnese passou do prazo de 7 dias', async function (this: ApiWorld) {
  await query(`UPDATE "anamneses" SET "expiresAt" = now() - interval '1 minute' WHERE "id" = $1`, [
    createdOf(this).anamnesis.id,
  ]);
});

/** The list runs the lazy expiry of the pending requests (RN19). */
When('o treinador lista as anamneses de {string}', async function (this: ApiWorld, name: string) {
  await this.request('GET', `/v1/clients/${clientIdOf(this, name)}/anamneses`);
});
