import { expect, test, type APIRequestContext } from '@playwright/test';
import {
  apiUrl,
  createClient,
  TRAINER_EMAIL,
  TRAINER_PASSWORD,
  trainerHeaders,
} from './support/api.js';

/**
 * Main flow of the assessments slice against the dev seed (`prisma/seeds/seed-dev.ts`).
 * The test creates a FEMALE client without a birth date:
 * the trainer switches the skinfold flag on, records the reference assessment of section 8.1,
 * and sees the results. No mocks: the API is reached through `E2E_API_URL`.
 */
/** Creates the client and switches its skinfold flag on. Returns the id of the client. */
async function prepareClient(request: APIRequestContext): Promise<string> {
  const headers = await trainerHeaders(request);
  const { id } = await createClient(request, headers, {
    name: 'Dobras E2E',
    sex: 'FEMALE',
    modality: 'PRESENCIAL',
  });
  const update = await request.put(`${apiUrl}/v1/clients/${id}/entitlements`, {
    headers,
    data: { entitlements: { SKINFOLD_ASSESSMENT: true } },
  });
  expect(update.ok(), `entitlement update answered ${update.status()}`).toBe(true);
  return id;
}

test.describe('assessments', () => {
  test('trainer enables the flag, records a skinfold assessment, and sees the results', async ({
    page,
    request,
  }) => {
    const CLIENT_ID = await prepareClient(request);

    await page.goto('/login');
    await page.locator('input[name="email"]').fill(TRAINER_EMAIL);
    await page.locator('input[name="password"]').fill(TRAINER_PASSWORD);
    await page.locator('form button[type="submit"]').first().click();
    await page.waitForURL(/\/app/);

    await page.goto(`/app/clients/${CLIENT_ID}/assessments/skinfold/new`);
    await expect(page.getByRole('heading', { level: 1 })).toContainText('Dobras cutâneas');
    await page.getByLabel('Altura (cm)').fill('165');
    await page.getByLabel('Peso (kg)').fill('52');
    await page.getByLabel('Idade na data (anos)').fill('34');
    const folds = page.getByRole('group', { name: 'Dobras (mm)' });
    const values: [string, string][] = [
      ['Peitoral', '5'],
      ['Tríceps', '7'],
      ['Axilar média', '3'],
      ['Subescapular', '5'],
      ['Coxa', '10'],
      ['Supra-ilíaca', '3'],
      ['Abdominal', '11'],
    ];
    for (const [label, value] of values) {
      await folds.getByRole('spinbutton', { name: label }).fill(value);
    }
    // Live preview (section 8.1, woman): 11,30 % of fat.
    const preview = page.getByTestId('skinfold-results');
    await expect(preview.locator('[data-result="fatPct"]')).toHaveText('11,30');
    await expect(preview.locator('[data-result="idealWeightKg"]')).toHaveText('61,50');

    await page.getByRole('button', { name: 'Registrar avaliação' }).click();
    await page.waitForURL(/\/app\/assessments\/[0-9a-f-]{36}$/);
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Dobras cutâneas');
    await expect(page.getByTestId('skinfold-results').locator('[data-result="fatPct"]')).toHaveText(
      '11,30',
    );

    await page.getByRole('button', { name: 'Voltar para as avaliações' }).click();
    await page.waitForURL(new RegExp(`/app/clients/${CLIENT_ID}/assessments$`));
    await expect(
      page.getByRole('button', { name: /Dobras cutâneas.*11,30/ }).first(),
    ).toBeVisible();
  });
});
