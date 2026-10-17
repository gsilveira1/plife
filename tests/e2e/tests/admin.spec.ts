import { expect, test } from '@playwright/test';
import { totp } from './totp.js';

/**
 * Admin console (RN05): the dev seed admin logs in with MFA, opens the console, requests access to a
 * tenant with a reason, and lands on the trainer area with the red support banner.
 * Credentials: `prisma/seeds/seed-dev.ts` (`E2E_ADMIN_*` override them). No mocks.
 */
const admin = {
  email: process.env.E2E_ADMIN_EMAIL ?? 'admin@personallife.local',
  password: process.env.E2E_ADMIN_PASSWORD ?? 'Admin123456!!',
  totpSecret: process.env.E2E_ADMIN_TOTP_SECRET ?? 'JBSWY3DPEHPK3PXPJBSWY3DPEHPK3PXP',
};

test.describe('admin console', () => {
  test('logs in with MFA, lists the tenants, and enters a tenant with a reason', async ({
    page,
  }) => {
    await page.goto('/login');
    await page.getByLabel('E-mail').fill(admin.email);
    await page.getByLabel('Senha', { exact: true }).fill(admin.password);
    await page.getByRole('button', { name: 'Entrar' }).click();
    await expect(page.getByRole('heading', { name: 'Verificação em duas etapas' })).toBeVisible();
    await page.getByLabel('Código de verificação').fill(totp(admin.totpSecret));
    await page.getByRole('button', { name: 'Verificar' }).click();

    await expect(page).toHaveURL(/\/admin/);
    await page.goto('/admin/tenants');
    await expect(page.getByRole('heading', { level: 1, name: 'Tenants' })).toBeVisible();
    // The access with reason is an action of the tenant detail dialog.
    await page.getByRole('button', { name: 'Detalhes' }).first().click();
    const access = page.getByRole('dialog').getByRole('button', { name: 'Acessar com motivo' });
    await expect(access).toBeVisible();
    await access.click();
    await page
      .getByLabel('Motivo')
      .fill('E2E: verificar a lista de clientes do tenant de demonstração');
    await page.getByRole('button', { name: 'Entrar no tenant' }).click();

    await expect(page).toHaveURL(/\/app\/clients/);
    const banner = page.getByRole('alert').filter({ hasText: 'Acesso de suporte ao tenant' });
    await expect(banner).toBeVisible();
    await expect(banner).toContainText('motivo: E2E: verificar a lista de clientes');

    await banner.getByRole('button', { name: 'Encerrar acesso' }).click();
    await expect(page).toHaveURL(/\/admin\/tenants/);
    await expect(page.getByRole('alert').filter({ hasText: 'Acesso de suporte' })).toHaveCount(0);
  });

  test('a trainer without platform membership cannot open the console', async ({ page }) => {
    await page.goto('/login');
    await page
      .getByLabel('E-mail')
      .fill(process.env.E2E_TRAINER_EMAIL ?? 'trainer@personallife.local');
    await page
      .getByLabel('Senha', { exact: true })
      .fill(process.env.E2E_TRAINER_PASSWORD ?? 'Trainer123456!');
    await page.getByRole('button', { name: 'Entrar' }).click();
    await expect(page).toHaveURL(/\/app/);
    await page.goto('/admin/tenants');
    await expect(page).toHaveURL(/\/app/);
  });
});
