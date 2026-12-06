import { expect, test } from '@playwright/test';
import { apiUrl, createClient, trainerHeaders } from './support/api.js';
import {
  loginAsTrainer,
  requestAnamnesisLink,
  submitAnamnesisAsClient,
} from './support/anamnesis.js';
import { lockTrainerNotices } from './support/notice-lock.js';

/**
 * Notice bell (notices plan, step 5) against the real app and API, no mocks: a "Sim" on the PAR-Q+
 * gives the trainer an urgent notice (RN38). The bell counts it, the row opens the anamnesis, the count
 * goes back to 0, and the row is resolved in "Todos".
 *
 * The specs share one seeded trainer. The notice lock keeps the other notice producers out while this
 * test counts.
 */

test.describe('notices', () => {
  test('a "Sim" on the PAR-Q+ gives an urgent notice that opens the anamnesis', async ({
    page,
    browser,
    request,
  }) => {
    test.setTimeout(240_000);
    const headers = await trainerHeaders(request);
    const client = await createClient(request, headers, {
      name: 'Aviso E2E',
      sex: 'MALE',
      modality: 'PRESENCIAL',
    });
    await loginAsTrainer(page);
    const url = await requestAnamnesisLink(page, client.id);

    const release = await lockTrainerNotices();
    try {
      // Older notices of the shared trainer must not change the count.
      const readAll = await request.post(`${apiUrl}/v1/notices/read-all`, { headers });
      expect(readAll.status(), 'read-all answered').toBe(204);

      const { close } = await submitAnamnesisAsClient(browser, url, { yes: ['parq.heart'] });
      await close();

      // A new page load reads the count again (the bell also polls every minute).
      await page.reload();
      const bell = page.getByRole('button', { name: 'Avisos, 1 não lido', exact: true });
      await expect(bell).toBeVisible();
      await expect(bell).toHaveText('1');
      await bell.click();

      const panel = page.getByRole('dialog', { name: 'Avisos' });
      await expect(panel.getByRole('tab', { name: 'Não lidos (1)' })).toHaveAttribute(
        'aria-selected',
        'true',
      );
      const row = panel.getByRole('listitem').filter({ hasText: client.name });
      await expect(row).toContainText(`${client.name} respondeu "sim" no PAR-Q+`);
      await expect(row.getByText('urgente', { exact: true })).toBeVisible();

      await row.getByRole('button').click();
      await expect(page).toHaveURL(/\/app\/anamneses\/[0-9a-f-]{36}$/);
      await expect(
        page.getByRole('heading', { level: 1, name: 'Respostas da anamnese' }),
      ).toBeVisible();
      await expect(panel).toBeHidden();

      const emptyBell = page.getByRole('button', { name: 'Avisos', exact: true });
      await expect(emptyBell).toBeVisible();
      await expect(emptyBell).toHaveText('');

      // The trainer opened the anamnesis: the notice is resolved, so it shows only in "Todos".
      await emptyBell.click();
      await expect(panel.getByText('Nenhum aviso novo. Tudo em dia.')).toBeVisible();
      await panel.getByRole('tab', { name: 'Todos' }).click();
      const resolved = panel.getByRole('listitem').filter({ hasText: client.name });
      await expect(resolved.getByText('resolvido', { exact: true })).toBeVisible();
      await expect(resolved.getByText('urgente', { exact: true })).toHaveCount(0);
      await expect(resolved.getByText(/respondeu "sim" no PAR-Q\+/)).toHaveCSS(
        'text-decoration-line',
        'line-through',
      );
    } finally {
      release();
    }
  });
});
