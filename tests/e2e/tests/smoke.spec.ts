import AxeBuilder from '@axe-core/playwright';
import { expect, test } from '@playwright/test';

/**
 * Smoke tests (@smoke): run on every PR against the preview app.
 * They use the real network: no route mocks, no fixtures.
 */
test.describe('smoke', () => {
  test('landing page loads @smoke', async ({ page }) => {
    const response = await page.goto('/');
    expect(response?.status(), 'the landing page answers 200').toBe(200);
    await expect(page).toHaveTitle(/PersonalLife/i);
    await expect(page.locator('main, [role="main"]').first()).toBeVisible();
  });

  test('login page renders the form @smoke', async ({ page }) => {
    await page.goto('/login');
    await expect(page.locator('form').first()).toBeVisible();
    await expect(page.locator('input[type="email"], input[name="email"]').first()).toBeVisible();
    await expect(page.locator('input[type="password"]').first()).toBeVisible();
    await expect(page.locator('form button[type="submit"]').first()).toBeVisible();
  });

  test('client link with an invalid token shows the PIN screen @smoke', async ({ page }) => {
    await page.goto('/l/invalid-token');
    // The PIN is six digits (section 7.5). The field is numeric or masked.
    const pinField = page
      .locator(
        'input[inputmode="numeric"], input[autocomplete="one-time-code"], input[type="password"]',
      )
      .first();
    await expect(pinField).toBeVisible();
    await expect(page.locator('form button[type="submit"]').first()).toBeVisible();
  });

  test('landing page has no serious accessibility violation @smoke', async ({ page }) => {
    await page.goto('/');
    const results = await new AxeBuilder({ page })
      .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'])
      .analyze();
    const serious = results.violations.filter(
      (v) => v.impact === 'serious' || v.impact === 'critical',
    );
    expect(
      serious,
      `axe found ${serious.length} serious or critical violations: ${serious.map((v) => v.id).join(', ')}`,
    ).toEqual([]);
  });
});
