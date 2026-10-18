import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import type { PlatformPlanCatalog } from '@personallife/contracts';
import { HttpError } from '../../services/http.ts';
import { expectNoA11yViolations } from '../../test/axe.ts';
import { fakeHttp, makeContainer, renderRoutes, trainerUser } from '../exercises/test-utils.tsx';
import { PLATFORM_PLANS_PATH } from './api.ts';
import { formatClientLimit } from './PlatformPlansPage.tsx';
import { PLATFORM_PLANS_ROUTE, platformPlansRoutes } from './routes.tsx';

const CATALOG: PlatformPlanCatalog = {
  plans: [
    { plan: 'FREE', clientLimit: 5, priceCents: 0 },
    { plan: 'START', clientLimit: 20, priceCents: 4990 },
    { plan: 'PRO', clientLimit: 60, priceCents: 123_456 },
    { plan: 'STUDIO', clientLimit: null, priceCents: null },
  ],
  currentPlan: 'START',
};

const permissions = [...trainerUser.permissions, 'tenant:read' as const];

/** Text of an element with the no-break space of `Intl` as a plain space. */
const plain = (element: HTMLElement) => (element.textContent ?? '').replace(/\s/g, ' ');

describe('formatClientLimit', () => {
  it('shows "até N" for a limit and "sem limite" for null', () => {
    expect(formatClientLimit(5)).toBe('até 5');
    expect(formatClientLimit(0)).toBe('até 0');
    expect(formatClientLimit(null)).toBe('sem limite');
  });
});

describe('PlatformPlansPage (RN43)', () => {
  it('shows the four plans with the limits, the prices, and a mark on the current plan', async () => {
    const http = fakeHttp();
    http.get.mockResolvedValue(CATALOG);
    const container = makeContainer(http, permissions);
    const { container: el } = renderRoutes(container, platformPlansRoutes, PLATFORM_PLANS_ROUTE);
    expect(await screen.findByRole('heading', { name: 'Planos da plataforma' })).toBeVisible();
    const items = await screen.findAllByRole('listitem');
    expect(items).toHaveLength(4);
    expect(items.map((item) => within(item).getByRole('heading').textContent)).toEqual([
      'FREE',
      'START',
      'PRO',
      'STUDIO',
    ]);
    expect(plain(items[0]!)).toContain('até 5');
    expect(plain(items[0]!)).toContain('R$ 0,00');
    expect(plain(items[1]!)).toContain('R$ 49,90');
    expect(plain(items[2]!)).toContain('R$ 1.234,56');
    expect(plain(items[3]!)).toContain('sem limite');
    expect(plain(items[3]!)).toContain('a definir');
    // Only the current plan has the mark.
    expect(items[1]).toHaveAttribute('aria-current', 'true');
    expect(within(items[1]!).getByText('Seu plano atual')).toBeVisible();
    for (const index of [0, 2, 3]) {
      expect(items[index]).not.toHaveAttribute('aria-current');
      expect(within(items[index]!).queryByText('Seu plano atual')).toBeNull();
    }
    expect(http.get).toHaveBeenCalledWith(PLATFORM_PLANS_PATH, expect.anything());
    await expectNoA11yViolations(el);
  });

  it('shows an error with a retry button when the catalog does not load', async () => {
    const http = fakeHttp();
    http.get
      .mockRejectedValueOnce(
        new HttpError({ type: 'about:blank', title: 'Service Unavailable', status: 503 }),
      )
      .mockResolvedValueOnce(CATALOG);
    const container = makeContainer(http, permissions);
    renderRoutes(container, platformPlansRoutes, PLATFORM_PLANS_ROUTE);
    expect(
      await screen.findByRole('heading', { name: 'Não foi possível carregar os planos.' }),
    ).toBeVisible();
    await userEvent.click(screen.getByRole('button', { name: 'Tentar novamente' }));
    await waitFor(() => expect(screen.getAllByRole('listitem')).toHaveLength(4));
  });

  it('sends a user without tenant:read away with a notice', async () => {
    const http = fakeHttp();
    const container = makeContainer(http, trainerUser.permissions);
    const { router } = renderRoutes(container, platformPlansRoutes, PLATFORM_PLANS_ROUTE);
    await waitFor(() => expect(router.state.location.pathname).not.toBe(PLATFORM_PLANS_ROUTE));
    expect(http.get).not.toHaveBeenCalled();
    expect(container.uiStore.getState().toasts[0]?.message).toBe(
      'Sua conta não tem acesso a esta área.',
    );
  });
});
