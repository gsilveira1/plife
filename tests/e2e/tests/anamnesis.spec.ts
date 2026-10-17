import { expect, test, type Page } from '@playwright/test';
import {
  CLIENT_PIN,
  createClient,
  TRAINER_EMAIL,
  TRAINER_PASSWORD,
  trainerHeaders,
} from './support/api.js';

/**
 * Anamnesis flow (RN13, RN19, RN20, RN38) against the real app and API, no mocks:
 * the trainer requests the anamnesis, the client opens the link with the PIN, accepts the consent,
 * answers every section, submits once, and the trainer sees the answered request.
 *
 * Needs the dev seed (`pnpm --filter @personallife/api db:seed:dev`) or E2E_TRAINER_EMAIL and
 * E2E_TRAINER_PASSWORD. The test creates its own client.
 */

async function loginAsTrainer(page: Page): Promise<void> {
  await page.goto('/login');
  await page.locator('input[type="email"], input[name="email"]').first().fill(TRAINER_EMAIL);
  await page.locator('input[type="password"]').first().fill(TRAINER_PASSWORD);
  await page.locator('form button[type="submit"]').first().click();
  await page.waitForURL(/\/app/);
}

/** Answers every visible question of the current section with a safe value ("Não" on the PAR-Q+). */
async function answerSection(page: Page): Promise<void> {
  const blocks = page.locator('[data-question-id]');
  const count = await blocks.count();
  for (let i = 0; i < count; i += 1) {
    const block = blocks.nth(i);
    // The yes/no radios are visually hidden inside their labels: click the label, as a user does.
    const no = block.getByRole('radio', { name: 'Não', exact: true });
    if (await no.count()) {
      await block.getByText('Não', { exact: true }).click();
      await expect(no).toBeChecked();
      continue;
    }
    const radios = block.getByRole('radio');
    if (await radios.count()) {
      await radios.first().check();
      continue;
    }
    const checkboxes = block.getByRole('checkbox');
    if (await checkboxes.count()) {
      await checkboxes.first().check();
      continue;
    }
    const number = block.locator('input[type="number"]');
    if (await number.count()) {
      await number.fill('3');
      continue;
    }
    const date = block.locator('input[type="date"]');
    if (await date.count()) {
      await date.fill('2026-01-15');
      continue;
    }
    const text = block.locator('textarea, input[type="text"]');
    if (await text.count()) await text.first().fill('Resposta do teste E2E');
  }
}

test.describe('anamnesis', () => {
  test('trainer requests, client answers once through the link, trainer reads', async ({
    page,
    browser,
    request,
  }) => {
    const { id: clientId } = await createClient(request, await trainerHeaders(request), {
      name: 'Anamnese E2E',
      sex: 'FEMALE',
      modality: 'PRESENCIAL',
    });
    await loginAsTrainer(page);
    await page.goto(`/app/clients/${clientId}/anamneses`);
    await expect(page.getByRole('heading', { level: 1, name: 'Anamneses' })).toBeVisible();
    await page.getByRole('button', { name: 'Solicitar anamnese' }).click();
    const dialog = page.getByRole('dialog');
    await expect(dialog).toBeVisible();
    const url = (await dialog.locator('output').textContent())?.trim() ?? '';
    expect(url, 'the dialog shows the link once').toMatch(/\/l\/[A-Za-z0-9_-]{43}$/);
    await dialog.getByRole('button', { name: 'Concluir' }).click();
    await expect(page.getByText('Aguardando resposta').first()).toBeVisible();

    // The client opens the link on another device (a fresh browser context, no cookies).
    const clientContext = await browser.newContext({ locale: 'pt-BR' });
    const client = await clientContext.newPage();
    await client.goto(url);
    await expect(client.getByRole('heading', { name: 'Olá! Digite seu PIN' })).toBeVisible();
    await client.getByLabel('Dígito 1 de 6').click();
    await client.keyboard.type(CLIENT_PIN);
    const consentTitle = client.getByRole('heading', { name: 'Antes de começar' });
    const formTitle = client.getByRole('heading', { name: 'Anamnese' });
    await expect(consentTitle.or(formTitle).first()).toBeVisible();
    if (await consentTitle.isVisible()) {
      await client.getByLabel('Li e aceito os termos de uso.').check();
      await client.getByLabel(/Autorizo o tratamento/).check();
      await client.getByRole('button', { name: 'Aceitar e continuar' }).click();
    }
    await expect(client.getByText(/Seção 1 de \d+/)).toBeVisible();

    for (let guard = 0; guard < 12; guard += 1) {
      await answerSection(client);
      const next = client.getByRole('button', { name: 'Próxima seção' });
      if (await next.isVisible()) {
        await next.click();
        continue;
      }
      await client.getByRole('button', { name: 'Revisar respostas' }).click();
      break;
    }
    await expect(client.getByRole('heading', { name: 'Revise suas respostas' })).toBeVisible();
    await client.getByRole('button', { name: 'Enviar anamnese' }).click();
    await client.getByRole('button', { name: 'Sim, enviar' }).click();
    await expect(client.getByRole('heading', { name: 'Anamnese enviada!' })).toBeVisible();

    // A reload shows the read-only answers: the single submission (RN19).
    await client.reload();
    await expect(client.getByRole('heading', { name: 'Anamnese já respondida' })).toBeVisible();
    await expect(client.getByRole('button', { name: 'Enviar anamnese' })).toHaveCount(0);
    await clientContext.close();

    // The trainer sees the answered request and opens the answers (the API audits the read).
    await page.reload();
    await expect(page.getByText('Respondida').first()).toBeVisible();
    await page.getByRole('link', { name: 'Ver respostas' }).first().click();
    await expect(
      page.getByRole('heading', { level: 1, name: 'Respostas da anamnese' }),
    ).toBeVisible();
    await expect(page.getByRole('region', { name: /PAR-Q\+/ })).toBeVisible();
  });
});
