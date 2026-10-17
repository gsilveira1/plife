import { expect, test, type Page } from '@playwright/test';

/**
 * Main flow of the clients slice against a deployed app with the dev seed (`pnpm db:seed:dev`):
 * log in as the seeded trainer, create a client, see it in the list, open the detail.
 * No network mocks. Override the credentials with E2E_TRAINER_EMAIL and E2E_TRAINER_PASSWORD.
 */
const TRAINER_EMAIL = process.env.E2E_TRAINER_EMAIL ?? 'trainer@personallife.local';
const TRAINER_PASSWORD = process.env.E2E_TRAINER_PASSWORD ?? 'Trainer123456!';

async function login(page: Page): Promise<void> {
  await page.goto('/login?next=%2Fapp%2Fclients');
  await page.getByLabel('E-mail').fill(TRAINER_EMAIL);
  await page.getByLabel('Senha', { exact: true }).fill(TRAINER_PASSWORD);
  await page.getByRole('button', { name: 'Entrar' }).click();
  await expect(page).toHaveURL(/\/app\/clients/);
}

test.describe('clients', () => {
  test('creates a client, sees it in the list, and opens the detail', async ({ page }) => {
    await login(page);
    await expect(page.getByRole('heading', { level: 1, name: 'Clientes' })).toBeVisible();

    const name = `E2E Cliente ${Date.now().toString(36)}`;
    await page.getByRole('button', { name: 'Novo cliente' }).first().click();
    await expect(page.getByRole('heading', { level: 1, name: 'Novo cliente' })).toBeVisible();
    await page.getByLabel('Nome').fill(name);
    await page.getByLabel('Modalidade').selectOption('CONSULTORIA');
    await page.getByLabel('PIN inicial (6 dígitos)').fill('123456');
    const submit = page.getByRole('button', { name: 'Cadastrar cliente' });
    await expect(submit).toBeEnabled();
    await submit.click();

    // The form goes to the detail of the new client.
    await expect(page.getByRole('heading', { level: 1, name })).toBeVisible();
    await expect(page.getByRole('tab', { name: 'Dados', selected: true })).toBeVisible();
    await expect(page.getByText(/Consultoria/)).toBeVisible();

    // The list shows the client with the modality badge; the search finds it.
    await page.getByRole('link', { name: 'Voltar para a lista de clientes' }).click();
    await page.getByLabel('Buscar por nome').fill(name);
    const card = page.getByRole('link', { name: `Abrir ${name}` });
    await expect(card).toBeVisible();
    await expect(card.getByText('Consultoria')).toBeVisible();
    await expect(card.getByText('Sem PIN')).toHaveCount(0);

    // Open the detail from the list and check the tabs.
    await card.click();
    await expect(page.getByRole('heading', { level: 1, name })).toBeVisible();
    await page.getByRole('tab', { name: 'Link e PIN' }).click();
    await expect(page.getByText('PIN definido.')).toBeVisible();
    await page.getByRole('tab', { name: 'Direitos' }).click();
    await expect(page.getByRole('switch', { name: 'Avaliação postural' })).toHaveAttribute(
      'aria-checked',
      'false',
    );
  });

  test('the create form validates before it calls the API', async ({ page }) => {
    await login(page);
    await page.goto('/app/clients/new');
    await page.getByRole('button', { name: 'Cadastrar cliente' }).click();
    // Field errors are descriptions of their fields (not live regions), and the focus moves to the first one.
    const name = page.getByLabel('Nome');
    await expect(name).toBeFocused();
    await expect(name).toHaveAccessibleDescription('Informe o nome (mínimo 2 letras).');
    await expect(page.getByLabel('Modalidade')).toHaveAccessibleDescription(
      'Escolha a modalidade.',
    );
  });
});
