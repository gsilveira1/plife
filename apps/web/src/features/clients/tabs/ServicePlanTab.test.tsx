import { fireEvent, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it } from 'vitest';
import { HttpError } from '../../../services/http.ts';
import { expectNoA11yViolations } from '../../../test/axe.ts';
import { todayInPlanZone } from '../../service-plans/format.ts';
import { PLAN_ID } from '../../service-plans/testing.tsx';
import {
  OTHER_PLAN_ID,
  installDialogClose,
  planContainer,
  samplePeriod,
  samplePlan,
} from '../../service-plans/testing.tsx';
import { ClientDetailPage } from '../ClientDetailPage.tsx';
import { CLIENT_ID, fakeNav, renderWithQuery, sampleClient } from '../testing.tsx';
import { ServicePlanTab } from './ServicePlanTab.tsx';

let setup: ReturnType<typeof planContainer>;

const HISTORY = {
  current: samplePeriod(),
  history: [
    samplePeriod({
      id: '6f1c2e3a-5b7d-4c8e-9f0a-1b2c3d4e5f81',
      planId: OTHER_PLAN_ID,
      planName: 'Presencial trimestral',
      priceCents: 80_000,
      period: 'QUARTERLY',
      startsOn: '2026-06-01',
      endsOn: '2026-09-01',
    }),
  ],
};

const ACTIVE_PLANS = {
  items: [
    samplePlan(),
    samplePlan({ id: OTHER_PLAN_ID, name: 'Plano anual', priceCents: 300_000, period: 'YEARLY' }),
  ],
  nextCursor: null,
};

function mockReads(history: unknown = HISTORY) {
  setup.http.get.mockImplementation((path: string) =>
    path.startsWith('/v1/service-plans') ? Promise.resolve(ACTIVE_PLANS) : Promise.resolve(history),
  );
}

function renderTab() {
  return renderWithQuery(
    setup.container,
    <ServicePlanTab
      container={setup.container}
      client={sampleClient()}
      newPlanHref="/app/service-plans/new"
    />,
  );
}

beforeEach(() => {
  setup = planContainer();
  installDialogClose();
});

describe('ServicePlanTab (section 16.1)', () => {
  it('shows the current plan with its start and price, and the history', async () => {
    mockReads();
    const { container } = renderTab();
    const current = await screen.findByRole('region', { name: 'Plano atual' });
    expect(current).toHaveTextContent('Consultoria mensal');
    expect(current).toHaveTextContent('R$ 300,00 · Mensal');
    expect(current).toHaveTextContent('Desde 01/09/2026');
    const history = screen.getByRole('region', { name: 'Histórico de planos' });
    const items = within(history).getAllByRole('listitem');
    expect(items).toHaveLength(1);
    expect(items[0]).toHaveTextContent('Presencial trimestral');
    expect(items[0]).toHaveTextContent('R$ 800,00 · Trimestral');
    expect(items[0]).toHaveTextContent('01/06/2026 a 01/09/2026');
    expect(screen.getByText('O cliente não vê o plano na página dele.')).toBeInTheDocument();
    expect(setup.http.get).toHaveBeenCalledWith(
      `/v1/clients/${CLIENT_ID}/service-plan`,
      expect.anything(),
    );
    await screen.findByRole('option', { name: /Plano anual/ });
    await expectNoA11yViolations(container);
  });

  it('changes the plan with the selected plan and the start date (default: today)', async () => {
    mockReads();
    setup.http.put.mockResolvedValue({
      current: samplePeriod({ planId: OTHER_PLAN_ID, planName: 'Plano anual' }),
      history: [samplePeriod({ endsOn: todayInPlanZone() })],
    });
    renderTab();
    expect(await screen.findByRole('heading', { name: 'Trocar plano' })).toBeInTheDocument();
    expect(screen.getByLabelText('Início')).toHaveValue(todayInPlanZone());
    await screen.findByRole('option', { name: /Plano anual/ });
    await userEvent.selectOptions(screen.getByLabelText('Plano'), OTHER_PLAN_ID);
    await userEvent.click(screen.getByRole('button', { name: 'Salvar plano' }));
    expect(setup.http.put).toHaveBeenCalledWith(
      `/v1/clients/${CLIENT_ID}/service-plan`,
      { planId: OTHER_PLAN_ID, startsOn: todayInPlanZone() },
      expect.anything(),
    );
    expect(await screen.findByRole('region', { name: 'Plano atual' })).toHaveTextContent(
      'Plano anual',
    );
    expect(setup.container.uiStore.getState().toasts[0]?.message).toBe(
      'Plano do cliente atualizado.',
    );
  });

  it('asks for a plan before it sends the change', async () => {
    mockReads({ current: null, history: [] });
    renderTab();
    expect(await screen.findByText('Este cliente não tem plano.')).toBeInTheDocument();
    expect(await screen.findByRole('heading', { name: 'Definir plano' })).toBeInTheDocument();
    await screen.findByRole('option', { name: /Plano anual/ });
    await userEvent.click(screen.getByRole('button', { name: 'Salvar plano' }));
    expect(screen.getByText('Escolha um plano.')).toBeInTheDocument();
    expect(screen.getByLabelText('Plano')).toHaveFocus();
    expect(setup.http.put).not.toHaveBeenCalled();
  });

  it('shows the 409 SERVICE_PLAN_INACTIVE and the 400 of an early start as form errors', async () => {
    mockReads();
    setup.http.put.mockRejectedValueOnce(
      new HttpError({
        type: 'about:blank',
        title: 'x',
        status: 409,
        code: 'SERVICE_PLAN_INACTIVE',
      }),
    );
    renderTab();
    await userEvent.selectOptions(await screen.findByLabelText('Plano'), OTHER_PLAN_ID);
    await userEvent.click(screen.getByRole('button', { name: 'Salvar plano' }));
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Este plano está inativo. Reative o plano ou escolha outro.',
    );

    setup.http.put.mockRejectedValueOnce(
      new HttpError({
        type: 'about:blank',
        title: 'x',
        status: 400,
        code: 'VALIDATION_FAILED',
        errors: [{ path: 'startsOn', message: 'A data deve ser depois de 01/09/2026.' }],
      }),
    );
    await userEvent.click(screen.getByRole('button', { name: 'Salvar plano' }));
    expect(await screen.findByText('A data deve ser depois de 01/09/2026.')).toBeInTheDocument();
    expect(screen.getByLabelText('Início')).toHaveAttribute('aria-invalid', 'true');
  });

  it('ends the current plan after a confirmation', async () => {
    mockReads();
    setup.http.delete.mockResolvedValue({
      current: null,
      history: [samplePeriod({ endsOn: todayInPlanZone() }), ...HISTORY.history],
    });
    renderTab();
    await userEvent.click(await screen.findByRole('button', { name: 'Encerrar plano' }));
    await userEvent.click(screen.getByRole('button', { name: 'Encerrar' }));
    expect(setup.http.delete).toHaveBeenCalledWith(
      `/v1/clients/${CLIENT_ID}/service-plan`,
      expect.anything(),
    );
    expect(await screen.findByText('Este cliente não tem plano.')).toBeInTheDocument();
    expect(setup.container.uiStore.getState().toasts[0]?.message).toBe('Plano encerrado.');
    // P2-W8: the dialog closes with the end, so the focus goes to the "Plano atual" heading, not to BODY.
    expect(screen.getByRole('heading', { name: 'Plano atual' })).toHaveFocus();
  });

  it('marks the plan and the start as required, with today as the maximum date (P2-W12, P2-A1)', async () => {
    mockReads();
    renderTab();
    const select = await screen.findByLabelText('Plano');
    const start = screen.getByLabelText('Início');
    expect(select).toBeRequired();
    expect(start).toBeRequired();
    expect(start).toHaveAttribute('max', todayInPlanZone());
    for (const id of ['client-plan-select', 'client-plan-start']) {
      expect(document.querySelector(`label[for="${id}"]`)?.className).toContain(
        "after:content-['*']",
      );
    }
  });

  it('refuses a start after today before it sends the change (P2-A1)', async () => {
    mockReads();
    renderTab();
    await screen.findByRole('option', { name: /Plano anual/ });
    await userEvent.selectOptions(screen.getByLabelText('Plano'), OTHER_PLAN_ID);
    fireEvent.change(screen.getByLabelText('Início'), { target: { value: '2999-01-01' } });
    await userEvent.click(screen.getByRole('button', { name: 'Salvar plano' }));
    expect(
      screen.getByText('A data de início deve ser hoje ou uma data passada.'),
    ).toBeInTheDocument();
    expect(screen.getByLabelText('Início')).toHaveFocus();
    expect(setup.http.put).not.toHaveBeenCalled();
  });

  it('refuses a new date for the current plan with the same price and period (P2-A6)', async () => {
    mockReads();
    renderTab();
    await screen.findByRole('option', { name: /Plano anual/ });
    await userEvent.selectOptions(screen.getByLabelText('Plano'), PLAN_ID);
    await userEvent.click(screen.getByRole('button', { name: 'Salvar plano' }));
    expect(
      screen.getByText(
        'O cliente já tem este plano desde 01/09/2026, com o mesmo preço e período.',
      ),
    ).toBeInTheDocument();
    expect(setup.http.put).not.toHaveBeenCalled();
  });

  it('shows a period with no end date without a lone "a" (P2-W18)', async () => {
    mockReads({
      current: null,
      history: [samplePeriod({ startsOn: '2026-06-01', endsOn: null })],
    });
    renderTab();
    const history = await screen.findByRole('region', { name: 'Histórico de planos' });
    const item = within(history).getByRole('listitem');
    expect(item).toHaveTextContent('Desde 01/06/2026');
    expect(item).not.toHaveTextContent(/ a $/);
  });

  it('links to the plan page when the tenant has no active plan', async () => {
    setup.http.get.mockImplementation((path: string) =>
      path.startsWith('/v1/service-plans')
        ? Promise.resolve({ items: [], nextCursor: null })
        : Promise.resolve({ current: null, history: [] }),
    );
    renderTab();
    expect(await screen.findByText(/Você ainda não tem planos ativos/)).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Criar um plano' })).toHaveAttribute(
      'href',
      '/app/service-plans/new',
    );
  });

  it('shows the plan without the write actions for a read-only user', async () => {
    setup = planContainer(['client:read:own', 'service-plan:read']);
    mockReads();
    renderTab();
    expect(await screen.findByRole('region', { name: 'Plano atual' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Encerrar plano' })).not.toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: 'Trocar plano' })).not.toBeInTheDocument();
  });
});

describe('ClientDetailPage "Plano" tab', () => {
  it('shows the tab only with `service-plan:read`', async () => {
    setup = planContainer(['client:read:own']);
    setup.http.get.mockResolvedValue(sampleClient());
    const first = renderWithQuery(
      setup.container,
      <ClientDetailPage container={setup.container} nav={fakeNav()} clientId={CLIENT_ID} />,
    );
    await screen.findByRole('tab', { name: 'Dados' });
    expect(screen.queryByRole('tab', { name: 'Plano' })).not.toBeInTheDocument();
    first.unmount();

    setup = planContainer();
    setup.http.get.mockImplementation((path: string) =>
      path === `/v1/clients/${CLIENT_ID}`
        ? Promise.resolve(sampleClient())
        : path.startsWith('/v1/service-plans')
          ? Promise.resolve(ACTIVE_PLANS)
          : Promise.resolve(HISTORY),
    );
    renderWithQuery(
      setup.container,
      <ClientDetailPage container={setup.container} nav={fakeNav()} clientId={CLIENT_ID} />,
    );
    await userEvent.click(await screen.findByRole('tab', { name: 'Plano' }));
    expect(await screen.findByRole('region', { name: 'Plano atual' })).toHaveTextContent(
      'Consultoria mensal',
    );
  });
});
