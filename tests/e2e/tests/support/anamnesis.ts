import { expect, type Browser, type Page } from '@playwright/test';
import { CLIENT_PIN, TRAINER_EMAIL, TRAINER_PASSWORD } from './api.js';

/**
 * Browser steps of the anamnesis flow that more than one spec uses: the trainer login, the request of
 * the link, and the answers of the client through the link.
 */

export async function loginAsTrainer(page: Page): Promise<void> {
  await page.goto('/login');
  await page.locator('input[type="email"], input[name="email"]').first().fill(TRAINER_EMAIL);
  await page.locator('input[type="password"]').first().fill(TRAINER_PASSWORD);
  await page.locator('form button[type="submit"]').first().click();
  await page.waitForURL(/\/app/);
}

/** On the anamnesis page of the client: requests an anamnesis and returns the link (shown once). */
export async function requestAnamnesisLink(page: Page, clientId: string): Promise<string> {
  await page.goto(`/app/clients/${clientId}/anamneses`);
  await expect(page.getByRole('heading', { level: 1, name: 'Anamneses' })).toBeVisible();
  await page.getByRole('button', { name: 'Solicitar anamnese' }).click();
  const dialog = page.getByRole('dialog');
  await expect(dialog).toBeVisible();
  const url = (await dialog.locator('output').textContent())?.trim() ?? '';
  expect(url, 'the dialog shows the link once').toMatch(/\/l\/[A-Za-z0-9_-]{43}$/);
  await dialog.getByRole('button', { name: 'Concluir' }).click();
  await expect(page.getByText('Aguardando resposta').first()).toBeVisible();
  return url;
}

export interface AnswerOptions {
  /** The ids of the yes/no questions that get "Sim". All the other yes/no questions get "Não". */
  yes?: readonly string[];
}

/**
 * Answers every visible question of the current section with a safe value. The loop counts the
 * questions again after each answer, because a "Sim" can show a follow-up question.
 */
export async function answerSection(page: Page, options: AnswerOptions = {}): Promise<void> {
  const blocks = page.locator('[data-question-id]');
  for (let i = 0; i < (await blocks.count()); i += 1) {
    const block = blocks.nth(i);
    const id = (await block.getAttribute('data-question-id')) ?? '';
    // The yes/no radios are visually hidden inside their labels: click the label, as a user does.
    const choice = options.yes?.includes(id) ? 'Sim' : 'Não';
    const radio = block.getByRole('radio', { name: choice, exact: true });
    if (await radio.count()) {
      await block.getByText(choice, { exact: true }).click();
      await expect(radio).toBeChecked();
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

/**
 * The client opens the link on another device (a fresh browser context, no cookies), enters the PIN,
 * accepts the consent, answers every section, and submits once.
 */
export async function submitAnamnesisAsClient(
  browser: Browser,
  url: string,
  options: AnswerOptions = {},
): Promise<{ client: Page; close: () => Promise<void> }> {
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
    await answerSection(client, options);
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
  return { client, close: () => clientContext.close() };
}
