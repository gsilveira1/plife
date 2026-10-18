import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it } from 'vitest';
import { expectNoA11yViolations } from '../../test/axe.ts';
import { renderWithQuery } from '../clients/testing.tsx';
import { ServicePlansListPage } from './ServicePlansListPage.tsx';
import { OTHER_PLAN_ID, fakePlansNav, planContainer, samplePlan } from './testing.tsx';

let setup: ReturnType<typeof planContainer>;

beforeEach(() => {
  setup = planContainer();
});

describe('ServicePlansListPage', () => {
  it('shows the name, the BRL price, the period, the state, and the number of clients', async () => {
    setup.http.get.mockResolvedValue({
      items: [
        samplePlan(),
        samplePlan({
          id: OTHER_PLAN_ID,
          name: 'Presencial anual',
          priceCents: 360_000,
          period: 'YEARLY',
          active: false,
          activeClients: 0,
        }),
      ],
      nextCursor: null,
    });
    const nav = fakePlansNav();
    const { container } = renderWithQuery(
      setup.container,
      <ServicePlansListPage container={setup.container} nav={nav} />,
    );
    const list = await screen.findByRole('list', { name: 'Planos de serviço' });
    const items = within(list).getAllByRole('listitem');
    expect(items).toHaveLength(2);
    expect(items[0]).toHaveTextContent('Consultoria mensal');
    expect(items[0]).toHaveTextContent('R$ 300,00 · Mensal');
    expect(items[0]).toHaveTextContent('Ativo');
    expect(items[0]).toHaveTextContent('2 cliente(s) neste plano');
    expect(items[1]).toHaveTextContent('R$ 3.600,00 · Anual');
    expect(items[1]).toHaveTextContent('Inativo');
    expect(setup.http.get).toHaveBeenCalledWith(
      '/v1/service-plans?limit=20',
      expect.objectContaining({ schema: expect.anything() }),
    );

    await userEvent.click(screen.getByRole('link', { name: 'Editar Consultoria mensal' }));
    expect(nav.toEdit).toHaveBeenCalledWith(samplePlan().id);
    await expectNoA11yViolations(container);
  });

  it('asks for the inactive plans when the filter is on', async () => {
    setup.http.get.mockResolvedValue({ items: [], nextCursor: null });
    renderWithQuery(
      setup.container,
      <ServicePlansListPage container={setup.container} nav={fakePlansNav()} />,
    );
    expect(await screen.findByText('Nenhum plano ainda')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('checkbox', { name: 'Mostrar planos inativos' }));
    expect(await screen.findByText('Nenhum plano encontrado')).toBeInTheDocument();
    expect(setup.http.get).toHaveBeenLastCalledWith(
      '/v1/service-plans?limit=20&includeInactive=true',
      expect.anything(),
    );
  });

  it('hides the write actions without `service-plan:write`', async () => {
    setup = planContainer(['service-plan:read']);
    setup.http.get.mockResolvedValue({ items: [samplePlan()], nextCursor: null });
    renderWithQuery(
      setup.container,
      <ServicePlansListPage container={setup.container} nav={fakePlansNav()} />,
    );
    expect(await screen.findByText('Consultoria mensal')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Novo plano' })).not.toBeInTheDocument();
    expect(screen.queryByRole('link')).not.toBeInTheDocument();
  });
});
