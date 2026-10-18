// Steps of features/exercicios/midia-do-exercicio.feature (patch 1: RN36, RN37, RN38). The scenarios do
// not need the media worker: they use YouTube items (READY at once) and a READY platform image from the
// database. Shared steps: "a resposta tem o status {int}" (health.steps.ts), "o código do erro é {string}"
// (common.steps.ts), and "que estou autenticado como treinador" (auth.steps.ts).
import assert from 'node:assert/strict';
import { Given, Then, When } from '@cucumber/cucumber';
import type {
  ExerciseMediaListResponse,
  LinkSheetResponse,
  ResolvedExerciseMedia,
} from '@personallife/contracts';
import {
  exerciseIdOf,
  insertPlatformImage,
  prepareSheetWithPlatformExercise,
  registerOtherTrainer,
} from '../support/midia.js';
import { linkRequest, openClientLink, stateOf } from '../support/treinos.js';
import type { ApiWorld } from '../support/world.js';

/** The video ids of the setup steps: 11 characters of the YouTube alphabet. */
const setupVideoUrl = (n: number) => `https://youtu.be/bddVideo${String(n).padStart(3, '0')}`;

async function addYoutube(world: ApiWorld, exerciseName: string, url: string): Promise<void> {
  await world.request('POST', `/v1/exercises/${exerciseIdOf(world, exerciseName)}/media/youtube`, {
    url,
    rightsConfirmed: true,
  });
}

/** The RN38 media list of the exercise in the sheet of the client page. Opens the link on first use. */
async function clientMediaOf(
  world: ApiWorld,
  exerciseName: string,
): Promise<ResolvedExerciseMedia[]> {
  if (!stateOf(world).linkSession) await openClientLink(world);
  const response = await linkRequest(world, 'GET', '/v1/link/sheet');
  assert.equal(response.status, 200, JSON.stringify(response.body));
  const exerciseId = exerciseIdOf(world, exerciseName);
  const body = response.body as LinkSheetResponse;
  const exercise = body.sheet?.exercises.find((item) => item.id === exerciseId);
  assert.ok(exercise, `the sheet of the client has no exercise "${exerciseName}"`);
  return exercise.media;
}

/** The ids of the platform items of the scenario, to tell the two RN38 lists apart. */
const platformItems = new WeakMap<ApiWorld, string[]>();

Given(
  'que o aluno tem uma ficha ativa com o exercício da plataforma {string}',
  async function (this: ApiWorld, name: string) {
    await prepareSheetWithPlatformExercise(this, name);
  },
);

Given(
  'que o exercício {string} tem uma imagem da plataforma',
  async function (this: ApiWorld, name: string) {
    const id = await insertPlatformImage(exerciseIdOf(this, name));
    platformItems.set(this, [...(platformItems.get(this) ?? []), id]);
  },
);

Given(
  'que o treinador adicionou {int} vídeo(s) do YouTube ao exercício {string}',
  async function (this: ApiWorld, count: number, name: string) {
    for (let n = 0; n < count; n += 1) {
      await addYoutube(this, name, setupVideoUrl(n));
      this.expectStatus(201);
    }
  },
);

When(
  'o treinador adiciona o vídeo do YouTube {string} ao exercício {string}',
  async function (this: ApiWorld, url: string, name: string) {
    await addYoutube(this, name, url);
  },
);

When(
  'outro treinador lista a mídia do exercício {string}',
  async function (this: ApiWorld, name: string) {
    const ownToken = this.accessToken;
    this.accessToken = await registerOtherTrainer(this);
    try {
      await this.request('GET', `/v1/exercises/${exerciseIdOf(this, name)}/media`);
    } finally {
      this.accessToken = ownToken;
    }
  },
);

Then(
  'a ficha do aluno mostra no exercício {string} o vídeo do YouTube {string}',
  async function (this: ApiWorld, name: string, youtubeId: string) {
    const media = await clientMediaOf(this, name);
    assert.deepEqual(
      media.map((item) => item.youtubeId),
      [youtubeId],
    );
  },
);

Then(
  'a ficha do aluno mostra no exercício {string} somente a mídia da plataforma',
  async function (this: ApiWorld, name: string) {
    const media = await clientMediaOf(this, name);
    const expected = platformItems.get(this) ?? [];
    assert.ok(expected.length > 0, 'the scenario has no platform media');
    assert.deepEqual(
      media.map((item) => item.id),
      expected,
    );
    assert.ok(media.every((item) => item.attribution !== null && item.variants?.thumb));
  },
);

Then(
  'a ficha do aluno mostra no exercício {string} somente a mídia do treinador',
  async function (this: ApiWorld, name: string) {
    const media = await clientMediaOf(this, name);
    const platform = new Set(platformItems.get(this) ?? []);
    assert.ok(media.length > 0, 'the client sees no media');
    assert.ok(
      media.every((item) => !platform.has(item.id) && item.kind === 'YOUTUBE'),
      `the two lists are mixed: ${JSON.stringify(media)}`,
    );
  },
);

Then('a lista de mídia não tem mídia de outro tenant', function (this: ApiWorld) {
  this.expectStatus(200);
  const body = this.lastResponse!.body as ExerciseMediaListResponse;
  assert.deepEqual(body.tenant, []);
  assert.equal(body.visibleOwner, null);
});
