import { expect, test, type APIRequestContext, type Page } from '@playwright/test';
import {
  apiUrl,
  CLIENT_PIN,
  createClient,
  TRAINER_EMAIL,
  TRAINER_PASSWORD,
  trainerHeaders,
  type AuthHeaders,
} from './support/api.js';

/**
 * Patch 1: media of the exercises (section 15.7, E2E), against the real app and API, no mocks:
 * - the trainer adds a YouTube link on the exercise screen;
 * - the client page shows the thumbnail and opens "Como fazer";
 * - after the pre-download, `context.setOffline(true)` and the image still shows;
 * - offline, a YouTube item shows the notice.
 *
 * Needs the API routes of section 15.6 and, for the offline image, the `worker` process group (the
 * image must become READY). Each test creates its own exercise, client, and sheet.
 */

const YOUTUBE_URL = 'https://www.youtube.com/watch?v=dQw4w9WgXcQ';
/** A valid 1x1 PNG. The worker converts it to WebP (section 15.3). */
const PNG_1X1 = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
  'base64',
);

async function createExercise(
  request: APIRequestContext,
  headers: AuthHeaders,
  name: string,
): Promise<string> {
  const response = await request.post(`${apiUrl}/v1/exercises`, {
    headers,
    data: { name, primaryMuscles: ['QUADRICEPS'] },
  });
  expect(response.ok(), `exercise create answered ${response.status()}`).toBe(true);
  return ((await response.json()) as { id: string }).id;
}

async function addYoutube(request: APIRequestContext, headers: AuthHeaders, exerciseId: string) {
  const response = await request.post(`${apiUrl}/v1/exercises/${exerciseId}/media/youtube`, {
    headers,
    data: { url: YOUTUBE_URL, rightsConfirmed: true },
  });
  expect(response.ok(), `youtube add answered ${response.status()}`).toBe(true);
}

/** presign -> PUT -> complete, then waits until the worker sets READY. */
async function addImage(request: APIRequestContext, headers: AuthHeaders, exerciseId: string) {
  const presign = await request.post(`${apiUrl}/v1/exercises/${exerciseId}/media/uploads`, {
    headers,
    data: {
      contentType: 'image/png',
      sizeBytes: PNG_1X1.length,
      caption: 'Posição inicial',
      rightsConfirmed: true,
    },
  });
  expect(presign.ok(), `presign answered ${presign.status()}`).toBe(true);
  const target = (await presign.json()) as {
    mediaId: string;
    uploadUrl: string;
    headers: Record<string, string>;
  };
  const put = await request.put(target.uploadUrl, { headers: target.headers, data: PNG_1X1 });
  expect(put.ok(), `PUT answered ${put.status()}`).toBe(true);
  const complete = await request.post(
    `${apiUrl}/v1/exercises/${exerciseId}/media/${target.mediaId}/complete`,
    { headers },
  );
  expect(complete.ok(), `complete answered ${complete.status()}`).toBe(true);
  await expect
    .poll(
      async () => {
        const list = await request.get(`${apiUrl}/v1/exercises/${exerciseId}/media`, { headers });
        const body = (await list.json()) as { tenant: Array<{ id: string; status: string }> };
        return body.tenant.find((item) => item.id === target.mediaId)?.status;
      },
      { timeout: 60_000, message: 'the media worker did not process the image' },
    )
    .toBe('READY');
}

/** A client with an active sheet of one workout with the exercise, and the CLIENT link. */
async function clientWithSheet(
  request: APIRequestContext,
  headers: AuthHeaders,
  exerciseId: string,
): Promise<string> {
  const { id: clientId } = await createClient(request, headers, {
    name: 'Mídia E2E',
    sex: 'FEMALE',
    modality: 'HIBRIDO',
  });
  const sheet = await request.post(`${apiUrl}/v1/clients/${clientId}/sheets`, {
    headers,
    data: {
      name: `Ficha Mídia ${Date.now().toString(36)}`,
      workouts: [
        {
          name: 'Treino A',
          order: 0,
          items: [{ exerciseId, order: 0, sets: 2, reps: '10', notes: 'Desça devagar.' }],
        },
      ],
    },
  });
  expect(sheet.ok(), `sheet create answered ${sheet.status()}`).toBe(true);
  const sheetId = ((await sheet.json()) as { id: string }).id;
  const activate = await request.post(`${apiUrl}/v1/sheets/${sheetId}/activate`, { headers });
  expect(activate.ok(), `sheet activate answered ${activate.status()}`).toBe(true);
  const link = await request.post(`${apiUrl}/v1/clients/${clientId}/link`, { headers, data: {} });
  expect(link.ok(), `link create answered ${link.status()}`).toBe(true);
  return ((await link.json()) as { url: string }).url;
}

async function unlock(client: Page, url: string): Promise<void> {
  await client.goto(url);
  await expect(client.getByRole('heading', { name: 'Olá! Digite seu PIN' })).toBeVisible();
  await client.getByLabel('Dígito 1 de 6').click();
  await client.keyboard.type(CLIENT_PIN);
  const consentTitle = client.getByRole('heading', { name: 'Antes de começar' });
  const start = client.getByRole('button', { name: 'Iniciar treino' });
  await expect(consentTitle.or(start).first()).toBeVisible();
  if (await consentTitle.isVisible()) {
    await client.getByLabel('Li e aceito os termos de uso.').check();
    await client.getByLabel(/Autorizo o tratamento/).check();
    await client.getByRole('button', { name: 'Aceitar e continuar' }).click();
  }
}

async function startWorkout(client: Page): Promise<void> {
  await client.getByRole('button', { name: 'Iniciar treino' }).click();
  await expect(client.getByRole('heading', { name: /Treino em andamento/ })).toBeVisible();
}

test.describe('exercise media', () => {
  test('trainer adds a YouTube link on the exercise screen', async ({ page, request }) => {
    const headers = await trainerHeaders(request);
    const exerciseId = await createExercise(request, headers, `Agacho E2E ${Date.now()}`);
    await page.goto('/login');
    await page.locator('input[type="email"], input[name="email"]').first().fill(TRAINER_EMAIL);
    await page.locator('input[type="password"]').first().fill(TRAINER_PASSWORD);
    await page.locator('form button[type="submit"]').first().click();
    await page.waitForURL(/\/app/);

    await page.goto(`/app/exercises/${exerciseId}/edit`);
    const section = page.locator('[data-media-manager]');
    await expect(section.getByRole('heading', { name: 'Mídia' })).toBeVisible();
    await section.getByLabel(/Declaro que tenho o direito de usar esta mídia/).check();
    await section.getByLabel('Link do YouTube').fill(YOUTUBE_URL);
    await section.getByRole('button', { name: 'Adicionar vídeo' }).click();
    await expect(page.getByText('Vídeo do YouTube adicionado.')).toBeVisible();
    const item = section.getByRole('listitem').filter({ hasText: 'Mídia 1: YouTube' });
    await expect(item).toContainText('Pronta');
  });

  test('client page shows the thumbnail and opens "Como fazer"', async ({ page, request }) => {
    const headers = await trainerHeaders(request);
    const name = `Agacho Link ${Date.now()}`;
    const exerciseId = await createExercise(request, headers, name);
    await addYoutube(request, headers, exerciseId);
    const url = await clientWithSheet(request, headers, exerciseId);

    await unlock(page, url);
    await startWorkout(page);
    const thumb = page.getByRole('button', { name: `Ver mídia de ${name}` });
    await expect(thumb.locator('img')).toHaveAttribute('src', /i\.ytimg\.com/);
    await thumb.click();
    const sheet = page.getByRole('dialog', { name: `Como fazer: ${name}` });
    await expect(sheet).toBeVisible();
    await expect(sheet.locator('iframe')).toHaveAttribute(
      'src',
      'https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ',
    );
    await expect(sheet.getByText('Desça devagar.')).toBeVisible();
    // The sheet does not block the session: a set can be marked with it open.
    await page.getByRole('button', { name: 'Marcar série 1 como feita' }).click();
    await expect(page.getByLabel('Série 1 concluída')).toBeVisible();
    await expect(sheet).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(sheet).toBeHidden();
  });

  test('offline YouTube item shows the thumbnail and the notice', async ({
    page,
    context,
    request,
  }) => {
    const headers = await trainerHeaders(request);
    const name = `Agacho Offline YT ${Date.now()}`;
    const exerciseId = await createExercise(request, headers, name);
    await addYoutube(request, headers, exerciseId);
    const url = await clientWithSheet(request, headers, exerciseId);

    await unlock(page, url);
    await startWorkout(page);
    await context.setOffline(true);
    await page.getByRole('button', { name: `Ver mídia de ${name}` }).click();
    const sheet = page.getByRole('dialog', { name: `Como fazer: ${name}` });
    await expect(sheet.getByText('Precisa de internet para ver este vídeo')).toBeVisible();
    await expect(sheet.locator('iframe')).toHaveCount(0);
    await context.setOffline(false);
  });

  test('after the pre-download, the image still shows offline', async ({
    page,
    context,
    request,
  }) => {
    test.setTimeout(120_000);
    const headers = await trainerHeaders(request);
    const name = `Agacho Offline ${Date.now()}`;
    const exerciseId = await createExercise(request, headers, name);
    await addImage(request, headers, exerciseId);
    const url = await clientWithSheet(request, headers, exerciseId);

    await unlock(page, url);
    await expect(page.getByText('Mídia pronta para usar offline')).toBeVisible({ timeout: 30_000 });
    // The service worker must control the page before the reload offline.
    await page.waitForFunction(() => navigator.serviceWorker?.controller !== null);
    await context.setOffline(true);
    await page.reload();
    await startWorkout(page);
    const image = page.getByRole('button', { name: `Ver mídia de ${name}` }).locator('img');
    await expect(image).toBeVisible();
    await expect
      .poll(() => image.evaluate((element) => (element as HTMLImageElement).naturalWidth))
      .toBeGreaterThan(0);
    await page.getByRole('button', { name: `Ver mídia de ${name}` }).click();
    const full = page
      .getByRole('dialog', { name: `Como fazer: ${name}` })
      .getByRole('img', { name: `${name}, Posição inicial` });
    await expect
      .poll(() => full.evaluate((element) => (element as HTMLImageElement).naturalWidth))
      .toBeGreaterThan(0);
    await context.setOffline(false);
  });
});
