import { expect, test, type APIRequestContext, type Page } from '@playwright/test';

/**
 * Main flow of the client-page slice against the dev seed (`prisma/seeds/seed-dev.ts`), no mocks:
 * the API prepares an active sheet and a CLIENT link for "Carla Híbrida". The client opens the link,
 * does the workout of the day with one set offline (outbox, section 6.3), and finishes it.
 * The trainer then sees the session, records an in-person session (RN25), and opens the dashboard.
 *
 * The API is reached through `E2E_API_URL`. The trainer pages need the training routes in the router
 * (`trainingRoutes` of `apps/web/src/features/training/routes.tsx`).
 */
const apiUrl = (process.env.E2E_API_URL ?? 'http://127.0.0.1:3000').replace(/\/$/, '');
const TRAINER_EMAIL = process.env.E2E_TRAINER_EMAIL ?? 'trainer@personallife.local';
const TRAINER_PASSWORD = process.env.E2E_TRAINER_PASSWORD ?? 'Trainer123456!';
/** "Carla Híbrida" of the dev seed: the two recorders and the two modes are valid (RN25). */
const CLIENT_ID = process.env.E2E_TRAINING_CLIENT_ID ?? '00000000-0000-4000-8000-000000000013';
const CLIENT_PIN = process.env.E2E_CLIENT_PIN ?? '123456';

interface Prepared {
  linkUrl: string;
  sheetName: string;
}

async function prepare(request: APIRequestContext): Promise<Prepared> {
  const login = await request.post(`${apiUrl}/v1/auth/login`, {
    data: { email: TRAINER_EMAIL, password: TRAINER_PASSWORD },
  });
  expect(login.ok(), `login answered ${login.status()}`).toBe(true);
  const { accessToken } = (await login.json()) as { accessToken: string };
  const headers = { authorization: `Bearer ${accessToken}` };
  const suffix = Date.now().toString(36);

  const exercise = await request.post(`${apiUrl}/v1/exercises`, {
    headers,
    data: { name: `Remada E2E ${suffix}` },
  });
  expect(exercise.ok(), `exercise create answered ${exercise.status()}`).toBe(true);
  const exerciseId = ((await exercise.json()) as { id: string }).id;

  const sheetName = `Ficha E2E ${suffix}`;
  const item = { exerciseId, order: 0, sets: 2, reps: '10', load: '20kg', restSeconds: 30 };
  const sheet = await request.post(`${apiUrl}/v1/clients/${CLIENT_ID}/sheets`, {
    headers,
    data: {
      name: sheetName,
      workouts: [
        { name: 'Treino A', order: 0, items: [item] },
        { name: 'Treino B', order: 1, items: [item] },
      ],
    },
  });
  expect(sheet.ok(), `sheet create answered ${sheet.status()}`).toBe(true);
  const sheetId = ((await sheet.json()) as { id: string }).id;
  const activate = await request.post(`${apiUrl}/v1/sheets/${sheetId}/activate`, { headers });
  expect(activate.ok(), `sheet activate answered ${activate.status()}`).toBe(true);

  const link = await request.post(`${apiUrl}/v1/clients/${CLIENT_ID}/link`, { headers, data: {} });
  expect(link.ok(), `link create answered ${link.status()}`).toBe(true);
  const linkUrl = ((await link.json()) as { url: string }).url;
  return { linkUrl, sheetName };
}

async function unlock(client: Page, url: string): Promise<void> {
  await client.goto(url);
  await expect(client.getByRole('heading', { name: 'Olá! Digite seu PIN' })).toBeVisible();
  await client.getByLabel('Dígito 1 de 6').click();
  await client.keyboard.type(CLIENT_PIN);
  const consentTitle = client.getByRole('heading', { name: 'Antes de começar' });
  const workoutBadge = client.getByText('Treino da vez');
  await expect(consentTitle.or(workoutBadge).first()).toBeVisible();
  if (await consentTitle.isVisible()) {
    await client.getByLabel('Li e aceito os termos de uso.').check();
    await client.getByLabel(/Autorizo o tratamento/).check();
    await client.getByRole('button', { name: 'Aceitar e continuar' }).click();
  }
}

test.describe('client page and training logs', () => {
  test('client trains with one set offline, the trainer records an in-person session', async ({
    page,
    browser,
    request,
  }) => {
    const prepared = await prepare(request);

    // The client opens the link on the phone (a fresh context, no cookies).
    const clientContext = await browser.newContext({ locale: 'pt-BR' });
    const client = await clientContext.newPage();
    await unlock(client, prepared.linkUrl);
    await expect(client.getByRole('heading', { name: prepared.sheetName })).toBeVisible();
    await expect(client.getByRole('radio', { name: /Treino A/ })).toBeChecked();
    await client.getByRole('button', { name: 'Iniciar treino' }).click();

    await client.getByRole('button', { name: 'Marcar série 1 como feita' }).click();
    await expect(client.getByRole('listitem', { name: 'Série 1 concluída' })).toBeVisible();
    await expect(client.getByText('Descanso', { exact: true })).toBeVisible();
    await client.getByRole('button', { name: 'Pular descanso' }).click();

    // No signal in the gym: the set waits in the outbox and goes out when the network returns.
    await clientContext.setOffline(true);
    await client.getByRole('button', { name: 'Marcar série 2 como feita' }).click();
    await expect(client.getByText(/registro\(s\) aguardando envio/)).toBeVisible();
    await clientContext.setOffline(false);
    await expect(client.getByText(/registro\(s\) aguardando envio/)).toHaveCount(0, {
      timeout: 20_000,
    });

    await client.getByRole('button', { name: 'Concluir treino' }).click();
    await client.getByRole('radio', { name: 'Esforço 8' }).click();
    await client.getByRole('button', { name: 'Concluir', exact: true }).click();
    await expect(client.getByText('Treino concluído! Bom descanso.')).toBeVisible();
    // RN21: the next workout of the day is B.
    await expect(client.getByRole('radio', { name: /Treino B/ })).toBeChecked();

    await client.getByRole('link', { name: 'Histórico' }).click();
    await expect(client.getByText('Treino A').first()).toBeVisible();
    await expect(client.getByText(/Esforço 8\/10/).first()).toBeVisible();
    await clientContext.close();

    // The trainer sees the session and records an in-person session of workout B.
    await page.goto('/login');
    await page.locator('input[name="email"]').fill(TRAINER_EMAIL);
    await page.locator('input[name="password"]').fill(TRAINER_PASSWORD);
    await page.locator('form button[type="submit"]').first().click();
    await page.waitForURL(/\/app/);

    await page.goto(`/app/clients/${CLIENT_ID}/sessions`);
    await expect(page.getByRole('heading', { level: 1, name: 'Treinos do cliente' })).toBeVisible();
    await expect(page.getByText('Treino A').first()).toBeVisible();
    await page.getByRole('link', { name: 'Registrar sessão presencial' }).click();
    await expect(
      page.getByRole('heading', { level: 1, name: 'Nova sessão presencial' }),
    ).toBeVisible();
    await page.getByRole('radio', { name: 'Treino B' }).check();
    await page.getByLabel('Esforço percebido (1 a 10)').selectOption('7');
    await page.getByRole('button', { name: 'Salvar sessão' }).click();
    await expect(page.getByText('Sessão registrada.')).toBeVisible();
    await expect(page.getByText(/Registrado pelo personal/).first()).toBeVisible();

    await page.goto('/app/dashboard');
    await expect(page.getByRole('heading', { level: 1, name: 'Painel' })).toBeVisible();
    await expect(page.getByText('Treinos nos últimos 7 dias')).toBeVisible();
  });
});
