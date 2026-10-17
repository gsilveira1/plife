import { screen } from '@testing-library/react';
import { beforeEach, describe, expect, it } from 'vitest';
import { HttpError } from '../../services/http.ts';
import { expectNoA11yViolations } from '../../test/axe.ts';
import { StatsPage } from './StatsPage.tsx';
import { makeTestContainer, platformUser, renderWithQuery } from './test-support.tsx';

let container: ReturnType<typeof makeTestContainer>;

beforeEach(() => {
  container = makeTestContainer();
  container.authStore.getState().setSession('tok', 900, platformUser);
});

describe('StatsPage', () => {
  it('shows the counters', async () => {
    container.get.mockResolvedValue({
      tenantsByPlan: { FREE: 3, START: 1, PRO: 2, STUDIO: 0 },
      users: 9,
      activeClients: 40,
      sessionsLast24h: 12,
    });
    const { container: el } = renderWithQuery(container, <StatsPage />);
    expect(await screen.findByText('40')).toBeInTheDocument();
    expect(screen.getByText('Sessões nas últimas 24 h')).toBeInTheDocument();
    expect(container.get).toHaveBeenCalledWith('/v1/admin/stats', expect.anything());
    await expectNoA11yViolations(el);
  });

  it('shows a visible error with retry', async () => {
    container.get.mockRejectedValue(
      new HttpError({ type: 'about:blank', title: 'x', status: 500, code: 'INTERNAL' }),
    );
    renderWithQuery(container, <StatsPage />);
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Não foi possível carregar os dados.',
    );
    expect(screen.getByRole('button', { name: 'Tentar novamente' })).toBeInTheDocument();
  });
});
