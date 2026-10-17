// Steps of features/treinos (RN21, RN22, RN25, section 6.3). The shared steps are in common.steps.ts,
// health.steps.ts, and auth.steps.ts. Every step text here starts with "o aluno" or "o treinador
// registra" so that it does not collide with the steps of the other slices.
import { randomUUID } from 'node:crypto';
import { Given, Then, When } from '@cucumber/cucumber';
import type {
  ClientModality,
  LinkSheetResponse,
  SessionMode,
  SessionPage,
  SessionRecorder,
} from '@personallife/contracts';
import {
  archiveSheet,
  countSessions,
  countSets,
  linkRequest,
  minutesAgo,
  openClientLink,
  prepareClient,
  required,
  sessionOf,
  stateOf,
} from '../support/treinos.js';
import type { ApiWorld } from '../support/world.js';

function setBody(exerciseId: string, setNumber: number, loggedAt: string) {
  return { id: randomUUID(), exerciseId, setNumber, reps: 10, loadKg: 20, done: true, loggedAt };
}

function firstWorkout(world: ApiWorld) {
  const sheet = required(stateOf(world).sheet, 'the sheet');
  return { sheet, workout: sheet.workouts[0]! };
}

Given(
  'que o aluno tem a modalidade {string} e uma ficha ativa',
  async function (this: ApiWorld, modality: string) {
    await prepareClient(this, 'Aluno', modality as ClientModality);
  },
);

Given('que o aluno abriu o link do cliente', async function (this: ApiWorld) {
  await openClientLink(this);
});

Given('que a ficha do aluno foi arquivada agora', async function (this: ApiWorld) {
  await archiveSheet(required(stateOf(this).sheet, 'the sheet').id);
});

When(
  'o treinador registra uma sessão presencial completa do aluno',
  async function (this: ApiWorld) {
    const state = stateOf(this);
    const { sheet, workout } = firstWorkout(this);
    const id = randomUUID();
    await this.request(
      'POST',
      `/v1/clients/${required(state.clientId, 'the client')}/sessions`,
      {
        id,
        sheetId: sheet.id,
        workoutId: workout.id,
        startedAt: minutesAgo(70),
        finishedAt: minutesAgo(10),
        perceivedEffort: 7,
        sets: workout.exerciseIds.map((exerciseId) => setBody(exerciseId, 1, minutesAgo(40))),
      },
      { headers: { 'idempotency-key': id } },
    );
  },
);

When(
  'o aluno inicia pelo link uma sessão no modo {string}',
  async function (this: ApiWorld, mode: string) {
    const { sheet, workout } = firstWorkout(this);
    await linkRequest(this, 'POST', '/v1/link/sessions', {
      id: randomUUID(),
      sheetId: sheet.id,
      workoutId: workout.id,
      startedAt: new Date().toISOString(),
      mode: mode as SessionMode,
    });
  },
);

Then(
  'a sessão foi registrada por {string} no modo {string}',
  function (this: ApiWorld, recordedBy: string, mode: string) {
    const session = sessionOf(this);
    if (session.recordedBy !== (recordedBy as SessionRecorder) || session.mode !== mode) {
      throw new Error(`expected ${recordedBy}/${mode}, got ${session.recordedBy}/${session.mode}`);
    }
  },
);

Given(
  'que o aluno iniciou pelo link uma sessão com uma chave de idempotência',
  async function (this: ApiWorld) {
    const state = stateOf(this);
    const { sheet, workout } = firstWorkout(this);
    state.idempotencyKey = randomUUID();
    state.sessionBody = {
      id: randomUUID(),
      sheetId: sheet.id,
      workoutId: workout.id,
      startedAt: minutesAgo(5),
    };
    await linkRequest(this, 'POST', '/v1/link/sessions', state.sessionBody, {
      'idempotency-key': state.idempotencyKey,
    });
    this.expectStatus(201);
  },
);

When('o aluno envia uma série do primeiro exercício', async function (this: ApiWorld) {
  const state = stateOf(this);
  const body = required(state.sessionBody, 'the session');
  const { workout } = firstWorkout(this);
  state.set = setBody(workout.exerciseIds[0]!, 1, new Date().toISOString());
  await linkRequest(this, 'POST', `/v1/link/sessions/${String(body.id)}/sets`, {
    sets: [state.set],
  });
});

When('o aluno envia a mesma série de novo', async function (this: ApiWorld) {
  const state = stateOf(this);
  const body = required(state.sessionBody, 'the session');
  await linkRequest(this, 'POST', `/v1/link/sessions/${String(body.id)}/sets`, {
    sets: [required(state.set, 'the set')],
  });
});

Then(
  'a sessão do aluno tem {int} série\\(s) gravada\\(s)',
  async function (this: ApiWorld, expected: number) {
    const body = required(stateOf(this).sessionBody, 'the session');
    const count = await countSets(String(body.id));
    if (count !== expected) throw new Error(`expected ${expected} set(s), got ${count}`);
  },
);

When(
  'o aluno inicia de novo a mesma sessão com a mesma chave de idempotência',
  async function (this: ApiWorld) {
    const state = stateOf(this);
    await linkRequest(
      this,
      'POST',
      '/v1/link/sessions',
      required(state.sessionBody, 'the session'),
      {
        'idempotency-key': required(state.idempotencyKey, 'the key'),
      },
    );
  },
);

When(
  'o aluno usa a mesma chave de idempotência para outra sessão',
  async function (this: ApiWorld) {
    const state = stateOf(this);
    await linkRequest(
      this,
      'POST',
      '/v1/link/sessions',
      { ...required(state.sessionBody, 'the session'), id: randomUUID() },
      { 'idempotency-key': required(state.idempotencyKey, 'the key') },
    );
  },
);

Then('a API indica que repetiu a resposta', function (this: ApiWorld) {
  const replayed = this.lastResponse?.headers.get('idempotency-replayed');
  if (replayed !== 'true') throw new Error(`expected a replayed answer, got "${replayed}"`);
});

Then(
  'o aluno tem {int} sessão\\(ões) registrada\\(s)',
  async function (this: ApiWorld, expected: number) {
    const count = await countSessions(required(stateOf(this).clientId, 'the client'));
    if (count !== expected) throw new Error(`expected ${expected} session(s), got ${count}`);
  },
);

When(
  'o aluno envia depois um treino feito sem internet há {int} minutos',
  async function (this: ApiWorld, minutes: number) {
    // The outbox sends the entries in their order: start, sets, finish (section 6.3).
    const { sheet, workout } = firstWorkout(this);
    const id = randomUUID();
    await linkRequest(
      this,
      'POST',
      '/v1/link/sessions',
      { id, sheetId: sheet.id, workoutId: workout.id, startedAt: minutesAgo(minutes) },
      { 'idempotency-key': id },
    );
    this.expectStatus(201);
    const sets = workout.exerciseIds.map((exerciseId) =>
      setBody(exerciseId, 1, minutesAgo(minutes - 10)),
    );
    for (const set of sets) {
      await linkRequest(
        this,
        'POST',
        `/v1/link/sessions/${id}/sets`,
        { sets: [set] },
        {
          'idempotency-key': set.id,
        },
      );
      this.expectStatus(200);
    }
    await linkRequest(this, 'PATCH', `/v1/link/sessions/${id}`, {
      finishedAt: minutesAgo(Math.max(1, minutes - 50)),
      perceivedEffort: 6,
    });
  },
);

Then(
  'o histórico do aluno mostra o treino concluído com {int} série\\(s)',
  async function (this: ApiWorld, expected: number) {
    const response = await linkRequest(this, 'GET', '/v1/link/history');
    const page = response.body as SessionPage;
    const latest = page.items[0];
    if (!latest || latest.finishedAt === null || latest.sets.length !== expected) {
      throw new Error(`unexpected history: ${JSON.stringify(page.items[0])}`);
    }
  },
);

Then('o treino da vez do aluno é {string}', async function (this: ApiWorld, name: string) {
  const response = await linkRequest(this, 'GET', '/v1/link/sheet');
  const sheet = response.body as LinkSheetResponse;
  const next = sheet.sheet?.workouts.find((w) => w.id === sheet.nextWorkoutId);
  if (next?.name !== name) throw new Error(`expected the next workout ${name}, got ${next?.name}`);
});
