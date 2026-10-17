import { expect, test, type Page } from '@playwright/test';

/**
 * Sheet builder flow (RN08, RN09, RN10) against the real app and API, no mocks: the trainer builds a
 * sheet with one workout and one exercise of the library, saves the draft, activates it, and sees it
 * as the active sheet of the client.
 *
 * Needs the dev seed (`pnpm --filter @personallife/api db:seed:dev`) and the exercises seed, or these
 * variables: E2E_TRAINER_EMAIL, E2E_TRAINER_PASSWORD, E2E_CLIENT_ID (a client of that trainer).
 */
const trainerEmail = process.env.E2E_TRAINER_EMAIL ?? 'trainer@personallife.local';
const trainerPassword = process.env.E2E_TRAINER_PASSWORD ?? 'Trainer123456!';
/** "Ana Presencial" of the dev seed. */
const clientId = process.env.E2E_CLIENT_ID ?? '00000000-0000-4000-8000-000000000011';

async function loginAsTrainer(page: Page): Promise<void> {
  await page.goto('/login');
  await page.locator('input[type="email"], input[name="email"]').first().fill(trainerEmail);
  await page.locator('input[type="password"]').first().fill(trainerPassword);
  await page.locator('form button[type="submit"]').first().click();
  await page.waitForURL(/\/app/);
}

test.describe('workout sheets', () => {
  test('trainer builds a sheet, saves the draft, and activates it', async ({ page }) => {
    const sheetName = `Hipertrofia E2E ${Date.now()}`;
    await loginAsTrainer(page);

    await page.goto(`/app/sheets/new?clientId=${clientId}`);
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Nova ficha');
    await page.getByLabel(/Nome da ficha/).fill(sheetName);
    await page.getByRole('button', { name: 'Adicionar treino' }).click();
    await expect(page.getByRole('tab', { name: 'Treino A' })).toHaveAttribute(
      'aria-selected',
      'true',
    );

    await page.getByRole('button', { name: 'Adicionar exercício' }).click();
    const picker = page.getByRole('dialog', { name: 'Escolher exercício' });
    await expect(picker).toBeVisible();
    const pick = picker.getByRole('button', { name: /^Adicionar: / }).first();
    const exerciseName = ((await pick.getAttribute('aria-label')) ?? '').replace(
      /^Adicionar: /,
      '',
    );
    await pick.click();
    await expect(picker).toBeHidden();
    const panel = page.getByRole('tabpanel');
    await expect(panel.getByText(`1. ${exerciseName}`)).toBeVisible();
    await panel.getByLabel('Repetições').fill('8-12');

    await page.getByRole('button', { name: 'Salvar ficha' }).click();
    await page.waitForURL(/\/app\/sheets\/[0-9a-f-]{36}$/);
    await expect(page.getByRole('heading', { level: 1 })).toHaveText(sheetName);
    await expect(page.locator('[data-status="DRAFT"]')).toHaveText('Rascunho');
    await expect(page.getByText(`1. ${exerciseName}`)).toBeVisible();

    await page.getByRole('button', { name: 'Ativar', exact: true }).click();
    const confirm = page.getByRole('dialog', { name: 'Ativar esta ficha?' });
    await expect(confirm).toContainText('A ficha ativa atual do cliente será arquivada');
    await confirm.getByRole('button', { name: 'Ativar ficha' }).click();
    await expect(page.getByText('Ficha ativada.')).toBeVisible();
    await expect(page.locator('[data-status="ACTIVE"]')).toHaveText('Ativa');

    await page.goto(`/app/clients/${clientId}/sheets`);
    const active = page.getByRole('region', { name: 'Ficha ativa' });
    await expect(active.getByRole('link', { name: new RegExp(sheetName) })).toBeVisible();
  });
});
