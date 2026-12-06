import { expect, test, type APIRequestContext } from '@playwright/test';
import { apiUrl, createClient, trainerHeaders, type AuthHeaders } from './support/api.js';
import {
  loginAsTrainer,
  requestAnamnesisLink,
  submitAnamnesisAsClient,
} from './support/anamnesis.js';

/**
 * Notice bell (notices plan, step 5) against the real app and API, no mocks: a "Sim" on the PAR-Q+
 * gives the trainer an urgent notice (RN38). The bell counts it, the row opens the anamnesis, the
 * notice leaves "Não lidos", and the row is resolved in "Todos".
 *
 * AV-T1: the specs and the Playwright projects share one seeded trainer, and other producers (other
 * specs, the anamnesis expiry) add notices at any time. Thus the test does not check an exact count. It
 * finds the row by the unique client name and the notice by the id of the anamnesis of the test.
 */

interface ListedNotice {
  id: string;
  type: string;
  anamnesisId: string | null;
  clientId: string | null;
  resolvedAt: string | null;
}

async function noticesOfClient(
  request: APIRequestContext,
  headers: AuthHeaders,
  tab: 'unread' | 'all',
  clientId: string,
): Promise<ListedNotice[]> {
  const response = await request.get(`${apiUrl}/v1/notices?tab=${tab}&limit=50`, { headers });
  expect(response.ok(), `notice list answered ${response.status()}`).toBe(true);
  const { items } = (await response.json()) as { items: ListedNotice[] };
  return items.filter((item) => item.clientId === clientId);
}

test.describe('notices', () => {
  test('a "Sim" on the PAR-Q+ gives an urgent notice that opens the anamnesis', async ({
    page,
    browser,
    request,
  }) => {
    test.setTimeout(120_000);
    const headers = await trainerHeaders(request);
    const client = await createClient(request, headers, {
      name: 'Aviso E2E',
      sex: 'MALE',
      modality: 'PRESENCIAL',
    });
    await loginAsTrainer(page);
    const url = await requestAnamnesisLink(page, client.id);

    const { close } = await submitAnamnesisAsClient(browser, url, { yes: ['parq.heart'] });
    await close();

    // The API has one open MEDICAL_CLEARANCE notice for the anamnesis of this client.
    const [created] = await noticesOfClient(request, headers, 'unread', client.id);
    expect(created, 'the notice of the client').toMatchObject({
      type: 'MEDICAL_CLEARANCE',
      resolvedAt: null,
    });

    // A new page load reads the count again (the bell also polls every minute).
    await page.reload();
    const bell = page.getByRole('button', { name: /^Avisos, \d+ não lidos?$/ });
    await expect(bell).toBeVisible();
    await expect(bell).toHaveText(/^([1-9]|9\+)$/);
    await bell.click();

    const panel = page.getByRole('dialog', { name: 'Avisos' });
    await expect(panel.getByRole('tab', { name: /^Não lidos \(\d+\)$/ })).toHaveAttribute(
      'aria-selected',
      'true',
    );
    const row = panel.getByRole('listitem').filter({ hasText: client.name });
    await expect(row).toContainText(`${client.name} respondeu "sim" no PAR-Q+`);
    await expect(row.getByText('urgente', { exact: true })).toBeVisible();

    await row.getByRole('button').click();
    await expect(page).toHaveURL(new RegExp(`/app/anamneses/${created!.anamnesisId}$`));
    await expect(
      page.getByRole('heading', { level: 1, name: 'Respostas da anamnese' }),
    ).toBeVisible();
    await expect(panel).toBeHidden();

    // The trainer opened the anamnesis: the notice is resolved.
    await expect
      .poll(async () => (await noticesOfClient(request, headers, 'unread', client.id)).length)
      .toBe(0);
    const [resolvedNotice] = await noticesOfClient(request, headers, 'all', client.id);
    expect(resolvedNotice?.id).toBe(created!.id);
    expect(resolvedNotice?.resolvedAt).not.toBeNull();

    // The row shows only in "Todos", with strikethrough.
    await page.reload();
    await page.getByRole('button', { name: /^Avisos/ }).click();
    await expect(panel.getByRole('listitem').filter({ hasText: client.name })).toHaveCount(0);
    await panel.getByRole('tab', { name: 'Todos' }).click();
    const resolved = panel.getByRole('listitem').filter({ hasText: client.name });
    await expect(resolved.getByText('resolvido', { exact: true })).toBeVisible();
    await expect(resolved.getByText('urgente', { exact: true })).toHaveCount(0);
    await expect(resolved.getByText(/respondeu "sim" no PAR-Q\+/)).toHaveCSS(
      'text-decoration-line',
      'line-through',
    );
  });
});
