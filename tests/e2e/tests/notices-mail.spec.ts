import { expect, test, type Page } from '@playwright/test';
import { TRAINER_EMAIL, TRAINER_PASSWORD, apiUrl, trainerHeaders } from './support/api.js';

/**
 * Notices plan, step 6: the switch "Avisos urgentes por e-mail" of the "Conta" page. The trainer turns
 * it off and on; the value stays after a reload. Against a deployed app with the dev seed, no mocks.
 * The switch is a value of the seeded trainer: only the desktop project runs this test, so that the
 * parallel projects do not change the same value at the same time.
 */
async function login(page: Page): Promise<void> {
  await page.goto('/login?next=%2Fapp%2Faccount');
  await page.getByLabel('E-mail').fill(TRAINER_EMAIL);
  await page.getByLabel('Senha', { exact: true }).fill(TRAINER_PASSWORD);
  await page.getByRole('button', { name: 'Entrar' }).click();
  await expect(page).toHaveURL(/\/app\/account/);
}

test.describe('urgent notice e-mail switch', () => {
  test('the trainer turns the switch off and on; the value stays after reload', async ({
    page,
    request,
  }, testInfo) => {
    test.skip(testInfo.project.name !== 'desktop', 'One project changes the seeded trainer.');

    // Start from the default value (on).
    const headers = await trainerHeaders(request);
    const me = await request.get(`${apiUrl}/v1/users/me`, { headers });
    expect(me.ok()).toBe(true);
    const { name } = (await me.json()) as { name: string };
    const reset = await request.put(`${apiUrl}/v1/users/me`, {
      headers,
      data: { name, urgentNoticeEmail: true },
    });
    expect(reset.ok(), `reset answered ${reset.status()}`).toBe(true);

    await login(page);
    const toggle = page.getByRole('switch', { name: 'Avisos urgentes por e-mail' });
    await expect(toggle).toHaveAttribute('aria-checked', 'true');

    await toggle.click();
    await expect(toggle).toHaveAttribute('aria-checked', 'false');
    await expect(page.getByText('Avisos urgentes por e-mail desligados.')).toBeVisible();
    await page.reload();
    await expect(toggle).toHaveAttribute('aria-checked', 'false');

    // The keyboard turns it on again.
    await toggle.focus();
    await page.keyboard.press('Space');
    await expect(toggle).toHaveAttribute('aria-checked', 'true');
    await page.reload();
    await expect(toggle).toHaveAttribute('aria-checked', 'true');
  });
});
