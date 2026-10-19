import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it } from 'vitest';
import { HttpError } from '../../services/http.ts';
import { expectNoA11yViolations } from '../../test/axe.ts';
import { renderWithQuery } from '../clients/testing.tsx';
import { ServicePlanEditPage } from './ServicePlanEditPage.tsx';
import { ServicePlanNewPage } from './ServicePlanNewPage.tsx';
import {
  PLAN_ID,
  fakePlansNav,
  installDialogClose,
  planContainer,
  samplePlan,
} from './testing.tsx';

let setup: ReturnType<typeof planContainer>;

beforeEach(() => {
  setup = planContainer();
  installDialogClose();
});

describe('ServicePlanNewPage', () => {
  it('shows the pt-BR field errors and focuses the first invalid field', async () => {
    renderWithQuery(
      setup.container,
      <ServicePlanNewPage container={setup.container} nav={fakePlansNav()} />,
    );
    await userEvent.type(screen.getByLabelText(/Preço/), '300.00');
    await userEvent.click(screen.getByRole('button', { name: 'Criar plano' }));
    expect(screen.getByText('Informe o nome do plano (2 a 80 caracteres).')).toBeInTheDocument();
    expect(
      screen.getByText('Informe o preço no formato 300,00 (até R$ 100.000,00).'),
    ).toBeInTheDocument();
    expect(screen.getByText('Escolha o período do plano.', { selector: 'p' })).toBeInTheDocument();
    expect(screen.getByLabelText(/Nome do plano/)).toHaveFocus();
    expect(setup.http.post).not.toHaveBeenCalled();
  });

  it('sends the price in centavos with an idempotency key', async () => {
    setup.http.post.mockResolvedValue(samplePlan());
    const nav = fakePlansNav();
    const { container } = renderWithQuery(
      setup.container,
      <ServicePlanNewPage container={setup.container} nav={nav} />,
    );
    await userEvent.type(screen.getByLabelText(/Nome do plano/), 'Consultoria mensal');
    await userEvent.type(screen.getByLabelText(/Preço/), '1.234,50');
    await userEvent.selectOptions(screen.getByLabelText('Período'), 'QUARTERLY');
    await userEvent.click(screen.getByRole('button', { name: 'Criar plano' }));
    expect(setup.http.post).toHaveBeenCalledWith(
      '/v1/service-plans',
      { name: 'Consultoria mensal', description: null, priceCents: 123_450, period: 'QUARTERLY' },
      expect.objectContaining({ idempotencyKey: expect.any(String) }),
    );
    expect(nav.toList).toHaveBeenCalled();
    expect(setup.container.uiStore.getState().toasts[0]?.message).toBe('Plano criado.');
    await expectNoA11yViolations(container);
  });

  it('marks the period as required, with a neutral first option (P2-W12)', () => {
    renderWithQuery(
      setup.container,
      <ServicePlanNewPage container={setup.container} nav={fakePlansNav()} />,
    );
    const period = screen.getByLabelText('Período');
    expect(period).toBeRequired();
    expect(document.querySelector('label[for="service-plan-period"]')?.className).toContain(
      "after:content-['*']",
    );
    expect(within(period).getAllByRole('option')[0]).toHaveTextContent('Selecione');
  });

  it('has a back link with a target of at least 48 x 48 px (P2-W10)', () => {
    renderWithQuery(
      setup.container,
      <ServicePlanNewPage container={setup.container} nav={fakePlansNav()} />,
    );
    expect(screen.getByRole('link', { name: 'Voltar para os planos' })).toHaveClass(
      'inline-flex',
      'min-h-12',
      'min-w-12',
      'items-center',
      'justify-center',
    );
  });

  it('shows the 409 CONFLICT of a taken name on the name field (P2-W20)', async () => {
    setup.http.post.mockRejectedValue(
      new HttpError({ type: 'about:blank', title: 'x', status: 409, code: 'CONFLICT' }),
    );
    renderWithQuery(
      setup.container,
      <ServicePlanNewPage container={setup.container} nav={fakePlansNav()} />,
    );
    await userEvent.type(screen.getByLabelText(/Nome do plano/), 'Consultoria mensal');
    await userEvent.type(screen.getByLabelText(/Preço/), '300');
    await userEvent.selectOptions(screen.getByLabelText('Período'), 'MONTHLY');
    await userEvent.click(screen.getByRole('button', { name: 'Criar plano' }));
    expect(await screen.findByText('Já existe um plano com este nome.')).toBeInTheDocument();
    const name = screen.getByLabelText(/Nome do plano/);
    expect(name).toHaveAttribute('aria-invalid', 'true');
    expect(name).toHaveAccessibleDescription('Já existe um plano com este nome.');
    expect(name).toHaveFocus();
    expect(screen.queryByText('Este registro já existe.')).not.toBeInTheDocument();
  });

  it('shows the 409 CONFLICT of a rename on the name field (P2-W20)', async () => {
    setup.http.get.mockResolvedValue(samplePlan());
    setup.http.patch.mockRejectedValue(
      new HttpError({ type: 'about:blank', title: 'x', status: 409, code: 'CONFLICT' }),
    );
    renderWithQuery(
      setup.container,
      <ServicePlanEditPage container={setup.container} nav={fakePlansNav()} planId={PLAN_ID} />,
    );
    const name = await screen.findByLabelText(/Nome do plano/);
    await userEvent.clear(name);
    await userEvent.type(name, 'Outro plano');
    await userEvent.click(screen.getByRole('button', { name: 'Salvar alterações' }));
    expect(await screen.findByText('Já existe um plano com este nome.')).toBeInTheDocument();
    expect(screen.getByLabelText(/Nome do plano/)).toHaveAttribute('aria-invalid', 'true');
  });
});

describe('ServicePlanEditPage', () => {
  it('fills the form in pt-BR and sends only the changed fields with the version', async () => {
    setup.http.get.mockResolvedValue(samplePlan({ version: 3 }));
    setup.http.patch.mockResolvedValue(samplePlan({ version: 4, priceCents: 35_000 }));
    const nav = fakePlansNav();
    renderWithQuery(
      setup.container,
      <ServicePlanEditPage container={setup.container} nav={nav} planId={PLAN_ID} />,
    );
    const price = await screen.findByLabelText(/Preço/);
    expect(price).toHaveValue('300,00');
    expect(
      screen.getByText('Mudar o preço não muda o preço dos clientes que já têm este plano.'),
    ).toBeInTheDocument();
    await userEvent.clear(price);
    await userEvent.type(price, '350,00');
    await userEvent.click(screen.getByRole('button', { name: 'Salvar alterações' }));
    expect(setup.http.patch).toHaveBeenCalledWith(
      `/v1/service-plans/${PLAN_ID}`,
      { version: 3, priceCents: 35_000 },
      expect.anything(),
    );
    expect(nav.toList).toHaveBeenCalled();
  });

  it('does not send a request when nothing changed', async () => {
    setup.http.get.mockResolvedValue(samplePlan());
    const nav = fakePlansNav();
    renderWithQuery(
      setup.container,
      <ServicePlanEditPage container={setup.container} nav={nav} planId={PLAN_ID} />,
    );
    await userEvent.click(await screen.findByRole('button', { name: 'Salvar alterações' }));
    expect(setup.http.patch).not.toHaveBeenCalled();
    expect(nav.toList).toHaveBeenCalled();
  });

  it('deactivates the plan', async () => {
    setup.http.get.mockResolvedValue(samplePlan({ version: 2 }));
    setup.http.patch.mockResolvedValue(samplePlan({ version: 3, active: false }));
    renderWithQuery(
      setup.container,
      <ServicePlanEditPage container={setup.container} nav={fakePlansNav()} planId={PLAN_ID} />,
    );
    await userEvent.click(await screen.findByRole('button', { name: 'Desativar plano' }));
    expect(setup.http.patch).toHaveBeenCalledWith(
      `/v1/service-plans/${PLAN_ID}`,
      { version: 2, active: false },
      expect.anything(),
    );
    expect(await screen.findByRole('button', { name: 'Reativar plano' })).toBeInTheDocument();
    expect(setup.container.uiStore.getState().toasts[0]?.message).toBe('Plano desativado.');
  });

  it('explains the 409 SERVICE_PLAN_IN_USE of a delete in pt-BR', async () => {
    setup.http.get.mockResolvedValue(samplePlan());
    setup.http.delete.mockRejectedValue(
      new HttpError({ type: 'about:blank', title: 'x', status: 409, code: 'SERVICE_PLAN_IN_USE' }),
    );
    const nav = fakePlansNav();
    const { container } = renderWithQuery(
      setup.container,
      <ServicePlanEditPage container={setup.container} nav={nav} planId={PLAN_ID} />,
    );
    await userEvent.click(await screen.findByRole('button', { name: 'Excluir plano' }));
    await userEvent.click(screen.getByRole('button', { name: 'Excluir' }));
    expect(setup.http.delete).toHaveBeenCalledWith(`/v1/service-plans/${PLAN_ID}`);
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Um cliente usa ou já usou este plano, por isso ele não pode ser excluído. Desative o plano.',
    );
    expect(nav.toList).not.toHaveBeenCalled();
    await expectNoA11yViolations(container);
  });

  it('deletes an unused plan and goes back to the list', async () => {
    setup.http.get.mockResolvedValue(samplePlan());
    setup.http.delete.mockResolvedValue(undefined);
    const nav = fakePlansNav();
    renderWithQuery(
      setup.container,
      <ServicePlanEditPage container={setup.container} nav={nav} planId={PLAN_ID} />,
    );
    await userEvent.click(await screen.findByRole('button', { name: 'Excluir plano' }));
    await userEvent.click(screen.getByRole('button', { name: 'Excluir' }));
    expect(nav.toList).toHaveBeenCalled();
    expect(setup.container.uiStore.getState().toasts[0]?.message).toBe('Plano excluído.');
  });

  it('shows the not found state', async () => {
    setup.http.get.mockRejectedValue(
      new HttpError({ type: 'about:blank', title: 'x', status: 404, code: 'NOT_FOUND' }),
    );
    renderWithQuery(
      setup.container,
      <ServicePlanEditPage container={setup.container} nav={fakePlansNav()} planId={PLAN_ID} />,
    );
    expect(await screen.findByText('Plano não encontrado.')).toBeInTheDocument();
  });
});
