import { Given, Then, When } from '@cucumber/cucumber';
import type { Assessment, Sex, SkinfoldResult } from '@personallife/contracts';
import {
  createClient,
  requireClientId,
  round2,
  setEntitlement,
  skinfoldBody,
  stateOf,
} from '../support/avaliacoes.js';
import type { ApiWorld } from '../support/world.js';

function parseFolds(text: string): number[] {
  return text.split(/,\s*|\s+e\s+/).map((part) => Number(part.trim()));
}

function lastSkinfold(world: ApiWorld): Extract<Assessment, { type: 'SKINFOLD' }> {
  const assessment = stateOf(world).assessment;
  if (!assessment || assessment.type !== 'SKINFOLD') {
    throw new Error('no skinfold assessment was registered in this scenario');
  }
  return assessment;
}

Given(
  'que existe um cliente {string} do sexo {string} com o direito a dobras ligado',
  async function (this: ApiWorld, name: string, sex: string) {
    const clientId = await createClient(this, name, sex as Sex);
    await setEntitlement(this, clientId, 'SKINFOLD_ASSESSMENT', true);
  },
);

Given(
  'que existe um cliente {string} do sexo {string} com o direito a dobras desligado',
  async function (this: ApiWorld, name: string, sex: string) {
    const clientId = await createClient(this, name, sex as Sex);
    await setEntitlement(this, clientId, 'SKINFOLD_ASSESSMENT', false);
  },
);

When(
  'o treinador registra uma avaliação de dobras com {int} anos, {int} kg e as dobras {}',
  async function (this: ApiWorld, ageYears: number, weightKg: number, folds: string) {
    const clientId = requireClientId(this);
    const response = await this.request(
      'POST',
      `/v1/clients/${clientId}/assessments/skinfold`,
      skinfoldBody(ageYears, weightKg, parseFolds(folds)),
    );
    if (response.status === 201) stateOf(this).assessment = response.body as Assessment;
  },
);

Given(
  'o treinador registrou uma avaliação de dobras para o cliente',
  async function (this: ApiWorld) {
    const clientId = requireClientId(this);
    const response = await this.request(
      'POST',
      `/v1/clients/${clientId}/assessments/skinfold`,
      skinfoldBody(34, 52, [5, 7, 3, 5, 10, 3, 11]),
    );
    this.expectStatus(201);
    stateOf(this).assessment = response.body as Assessment;
  },
);

When(
  'o treinador pede a prévia do cálculo para o sexo {string} com {int} anos, {int} kg e as dobras {}',
  async function (this: ApiWorld, sex: string, ageYears: number, weightKg: number, folds: string) {
    const body = skinfoldBody(ageYears, weightKg, parseFolds(folds));
    await this.request('POST', '/v1/assessments/skinfold/preview', {
      sex,
      ageYears,
      heightCm: body.heightCm,
      weightKg,
      folds: body.folds,
    });
  },
);

When('o treinador desliga o direito a dobras do cliente', async function (this: ApiWorld) {
  await setEntitlement(this, requireClientId(this), 'SKINFOLD_ASSESSMENT', false);
});

Then('a avaliação registrada tem {float}% de gordura', function (this: ApiWorld, fatPct: number) {
  const actual = round2(lastSkinfold(this).result.fatPct);
  if (actual !== fatPct) throw new Error(`expected ${fatPct}% of fat, got ${actual}%`);
});

Then(
  'a avaliação registrada guarda o protocolo {string} e a versão do cálculo',
  function (this: ApiWorld, protocol: string) {
    const result = lastSkinfold(this).result;
    if (result.protocol !== protocol)
      throw new Error(`expected protocol ${protocol}, got ${result.protocol}`);
    if (!Number.isInteger(result.formulaVersion) || result.formulaVersion < 1) {
      throw new Error(`expected a formula version >= 1, got ${String(result.formulaVersion)}`);
    }
  },
);

Then(
  'a avaliação registrada tem o peso ideal de {float} kg',
  function (this: ApiWorld, idealWeightKg: number) {
    const actual = round2(lastSkinfold(this).result.idealWeightKg);
    if (actual !== idealWeightKg)
      throw new Error(`expected ideal weight ${idealWeightKg} kg, got ${actual} kg`);
  },
);

Then('a prévia tem {float}% de gordura', function (this: ApiWorld, fatPct: number) {
  const result = this.lastResponse?.body as SkinfoldResult | undefined;
  const actual = result ? round2(result.fatPct) : undefined;
  if (actual !== fatPct)
    throw new Error(`expected ${fatPct}% of fat in the preview, got ${String(actual)}`);
});

Then('o código do erro é {string}', function (this: ApiWorld, code: string) {
  const body = this.lastResponse?.body as { code?: string } | undefined;
  if (body?.code !== code)
    throw new Error(`expected error code ${code}, got ${String(body?.code)}`);
});

Then(
  'a lista de avaliações do cliente tem {int} item(s)',
  async function (this: ApiWorld, count: number) {
    const response = await this.request('GET', `/v1/clients/${requireClientId(this)}/assessments`);
    this.expectStatus(200);
    const items = (response.body as { items: unknown[] }).items;
    if (items.length !== count)
      throw new Error(`expected ${count} assessment(s), got ${items.length}`);
  },
);

Given(
  'o cliente tem o PIN {string} e um link de cliente',
  async function (this: ApiWorld, pin: string) {
    const clientId = requireClientId(this);
    await this.request('PUT', `/v1/clients/${clientId}/pin`, { pin });
    this.expectStatus(204);
    const link = await this.request('POST', `/v1/clients/${clientId}/link`);
    this.expectStatus(201);
    const url = (link.body as { url: string }).url;
    stateOf(this).linkToken = url.split('/l/')[1];
  },
);

When(
  'o cliente abre o link com o PIN {string} e aceita o termo',
  async function (this: ApiWorld, pin: string) {
    const token = stateOf(this).linkToken;
    if (!token) throw new Error('no client link in this scenario');
    const unlocked = await this.request('POST', '/v1/link/unlock', { token, pin }, { auth: false });
    this.expectStatus(200);
    const session = (unlocked.body as { sessionToken: string }).sessionToken;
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

Then(
  'o cliente vê {int} avaliação/avaliações na aba de avaliações',
  async function (this: ApiWorld, count: number) {
    const session = stateOf(this).linkSession;
    if (!session) throw new Error('the client has no link session in this scenario');
    const response = await this.request('GET', '/v1/link/assessments', undefined, {
      auth: false,
      headers: { authorization: `Bearer ${session}` },
    });
    this.expectStatus(200);
    const assessments = (response.body as { assessments: unknown[] }).assessments;
    if (assessments.length !== count)
      throw new Error(`expected ${count} assessment(s) for the client, got ${assessments.length}`);
  },
);
