import { expect, test } from '@playwright/test';
import { createClient, trainerHeaders } from './support/api.js';
import {
  loginAsTrainer,
  requestAnamnesisLink,
  submitAnamnesisAsClient,
} from './support/anamnesis.js';
import { lockTrainerNotices } from './support/notice-lock.js';

/**
 * Anamnesis flow (RN13, RN19, RN20, RN38) against the real app and API, no mocks:
 * the trainer requests the anamnesis, the client opens the link with the PIN, accepts the consent,
 * answers every section, submits once, and the trainer sees the answered request.
 *
 * Needs the dev seed (`pnpm --filter @personallife/api db:seed:dev`) or E2E_TRAINER_EMAIL and
 * E2E_TRAINER_PASSWORD. The test creates its own client.
 */

test.describe('anamnesis', () => {
  test('trainer requests, client answers once through the link, trainer reads', async ({
    page,
    browser,
    request,
  }) => {
    // The submission gives the trainer a notice until the trainer reads the answers (notice lock).
    test.setTimeout(240_000);
    const { id: clientId } = await createClient(request, await trainerHeaders(request), {
      name: 'Anamnese E2E',
      sex: 'FEMALE',
      modality: 'PRESENCIAL',
    });
    await loginAsTrainer(page);
    const url = await requestAnamnesisLink(page, clientId);

    const release = await lockTrainerNotices();
    try {
      const { client, close } = await submitAnamnesisAsClient(browser, url);
      // A reload shows the read-only answers: the single submission (RN19).
      await client.reload();
      await expect(client.getByRole('heading', { name: 'Anamnese já respondida' })).toBeVisible();
      await expect(client.getByRole('button', { name: 'Enviar anamnese' })).toHaveCount(0);
      await close();

      // The trainer sees the answered request and opens the answers (the API audits the read).
      await page.reload();
      await expect(page.getByText('Respondida').first()).toBeVisible();
      await page.getByRole('link', { name: 'Ver respostas' }).first().click();
      await expect(
        page.getByRole('heading', { level: 1, name: 'Respostas da anamnese' }),
      ).toBeVisible();
      await expect(page.getByRole('region', { name: /PAR-Q\+/ })).toBeVisible();
    } finally {
      release();
    }
  });
});
