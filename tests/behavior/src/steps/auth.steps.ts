import { strict as assert } from 'node:assert';
import { randomBytes, randomUUID } from 'node:crypto';
import { Given, Then, When } from '@cucumber/cucumber';
import type { RegisterTrainerRequest, TokenResponse } from '@personallife/contracts';
import { query } from '../support/db.js';
import {
  pendingRegistrationId,
  plantRegistrationToken,
  requestRegistration,
} from '../support/registration.js';
import { trainerCredentials, type ApiWorld } from '../support/world.js';

Given('que estou autenticado como treinador', async function (this: ApiWorld) {
  await this.loginAsTrainer();
});

// --- S8: sign-up with the e-mail confirmation ------------------------------

interface SignUpState {
  input?: RegisterTrainerRequest;
  token?: string;
}

const states = new WeakMap<ApiWorld, SignUpState>();

function stateOf(world: ApiWorld): SignUpState {
  let state = states.get(world);
  if (!state) {
    state = {};
    states.set(world, state);
  }
  return state;
}

/** Wave C: the password goes with the confirmation, not with the sign-up. */
const CONFIRM_PASSWORD = 'Cadastro-senha-BDD-1';

function newSignUp(name = 'Treinadora Cadastro BDD'): RegisterTrainerRequest {
  return {
    name,
    email: `cadastro-${Date.now()}-${randomUUID().slice(0, 8)}@personallife.test`,
    acceptedTermsVersion: process.env.BDD_TERMS_VERSION ?? '2026-10',
  };
}

function requireInput(world: ApiWorld): RegisterTrainerRequest {
  const input = stateOf(world).input;
  if (!input) throw new Error('no sign-up in this scenario');
  return input;
}

When('peço o cadastro com um e-mail novo', async function (this: ApiWorld) {
  const input = newSignUp();
  stateOf(this).input = input;
  await this.request('POST', '/v1/auth/register', input, { auth: false });
});

When('peço o cadastro com o e-mail do treinador autenticado', async function (this: ApiWorld) {
  const { email } = trainerCredentials();
  await this.request('POST', '/v1/auth/register', { ...newSignUp(), email }, { auth: false });
});

Then('a resposta do cadastro é {string}', function (this: ApiWorld, status: string) {
  assert.deepEqual(this.lastResponse?.body, { status });
});

Then('não existe conta com o e-mail do cadastro', async function (this: ApiWorld) {
  const rows = await query<{ n: number }>(
    `SELECT count(*)::int AS n FROM "users" WHERE "email" = $1`,
    [requireInput(this).email],
  );
  assert.equal(rows[0]?.n, 0);
});

Then('o job de e-mail do cadastro guarda só ids', async function (this: ApiWorld) {
  const input = requireInput(this);
  const id = await pendingRegistrationId(input.email);
  const rows = await query<{ data: unknown; output: unknown }>(
    `SELECT data, output FROM pgboss.job WHERE name = 'auth.mail' AND data->>'subjectId' = $1`,
    [id],
  );
  // The CI API runs the job runner (JOBS_ENABLED=true), so the API sends one job for the sign-up.
  assert.equal(rows.length, 1, 'one auth.mail job for the sign-up');
  assert.deepEqual(rows[0]?.data, { kind: 'REGISTER_CONFIRM', subjectId: id });
  const dump = JSON.stringify(rows);
  assert.ok(!dump.includes(input.email), 'pgboss.job must not keep the e-mail');
  assert.ok(!dump.includes(input.name), 'pgboss.job must not keep the name');
});

When('confirmo o cadastro com o link do e-mail', async function (this: ApiWorld) {
  const state = stateOf(this);
  state.token = await plantRegistrationToken(requireInput(this).email);
  await this.request(
    'POST',
    '/v1/auth/register/confirm',
    { token: state.token, password: CONFIRM_PASSWORD },
    { auth: false },
  );
});

Then('a confirmação abre a sessão do novo treinador', async function (this: ApiWorld) {
  const session = this.lastResponse?.body as TokenResponse;
  assert.equal(session.user.email, requireInput(this).email);
  assert.ok(session.user.tenantId, 'the new trainer has a tenant');
  this.accessToken = session.accessToken;
  const me = await this.request('GET', '/v1/auth/me');
  assert.equal(me.status, 200);
});

Given('que um treinador confirmou o cadastro', async function (this: ApiWorld) {
  const state = stateOf(this);
  state.input = newSignUp();
  await requestRegistration(this, state.input);
  state.token = await plantRegistrationToken(state.input.email);
  const confirmed = await this.request(
    'POST',
    '/v1/auth/register/confirm',
    { token: state.token, password: CONFIRM_PASSWORD },
    { auth: false },
  );
  assert.equal(confirmed.status, 200);
});

When('confirmo o cadastro de novo com o mesmo link', async function (this: ApiWorld) {
  const token = stateOf(this).token;
  if (!token) throw new Error('no confirmation token in this scenario');
  await this.request(
    'POST',
    '/v1/auth/register/confirm',
    { token, password: CONFIRM_PASSWORD },
    { auth: false },
  );
});

When('confirmo o cadastro com um link desconhecido', async function (this: ApiWorld) {
  await this.request(
    'POST',
    '/v1/auth/register/confirm',
    { token: randomBytes(32).toString('base64url'), password: CONFIRM_PASSWORD },
    { auth: false },
  );
});

// --- Wave C: P2-S1 and P2-S6 ---------------------------------------------------

When(
  'outra pessoa pede o cadastro com o mesmo e-mail e o nome {string}',
  async function (this: ApiWorld, name: string) {
    const input = requireInput(this);
    await this.request(
      'POST',
      '/v1/auth/register',
      { ...input, name, tenantName: 'Studio de Outra Pessoa' },
      { auth: false },
    );
  },
);

Then('a sessão da confirmação tem o nome do primeiro cadastro', function (this: ApiWorld) {
  const session = this.lastResponse?.body as TokenResponse;
  assert.equal(session.user.name, requireInput(this).name);
  assert.equal(session.user.memberships[0]?.tenantName, requireInput(this).name);
});

When('peço o cadastro com uma versão antiga dos termos', async function (this: ApiWorld) {
  const input = { ...newSignUp(), acceptedTermsVersion: '2000-01' };
  stateOf(this).input = input;
  await this.request('POST', '/v1/auth/register', input, { auth: false });
});
