import { screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { HttpError } from '../../services/http.ts';
import { expectNoA11yViolations } from '../../test/axe.ts';
import { ClientForm } from './ClientForm.tsx';
import { ClientNewPage } from './ClientNewPage.tsx';
import { fakeContainer, fakeNav, renderWithQuery, sampleClient } from './testing.tsx';

let setup: ReturnType<typeof fakeContainer>;

beforeEach(() => {
  setup = fakeContainer();
});

describe('ClientForm', () => {
  it('validates with the contracts before it submits (name and modality required, PIN 6 digits)', async () => {
    const onSubmit = vi.fn();
    const { container } = renderWithQuery(
      setup.container,
      <ClientForm
        mode="create"
        telemetry={setup.container.telemetry}
        onSubmit={onSubmit}
        onCancel={() => undefined}
      />,
    );
    await userEvent.type(screen.getByLabelText('PIN inicial (6 dígitos)'), '123');
    await userEvent.click(screen.getByRole('button', { name: 'Cadastrar cliente' }));
    // The focus moves to the first invalid field. Field errors are descriptions, not live regions.
    const name = screen.getByLabelText('Nome');
    await vi.waitFor(() => expect(name).toHaveFocus());
    expect(name).toHaveAccessibleDescription('Informe o nome (mínimo 2 letras).');
    expect(screen.getByLabelText('Modalidade')).toHaveAccessibleDescription(
      'Escolha a modalidade.',
    );
    expect(screen.getByLabelText('PIN inicial (6 dígitos)')).toHaveAccessibleDescription(
      'O PIN deve ter 6 dígitos.',
    );
    expect(screen.queryAllByRole('alert')).toHaveLength(0);
    expect(onSubmit).not.toHaveBeenCalled();
    await expectNoA11yViolations(container);
  });

  it('submits the normalized values of the create form', async () => {
    const onSubmit = vi.fn().mockResolvedValue(undefined);
    renderWithQuery(
      setup.container,
      <ClientForm
        mode="create"
        telemetry={setup.container.telemetry}
        onSubmit={onSubmit}
        onCancel={() => undefined}
      />,
    );
    await userEvent.type(screen.getByLabelText('Nome'), '  Ana Silva ');
    await userEvent.selectOptions(screen.getByLabelText('Modalidade'), 'CONSULTORIA');
    await userEvent.type(screen.getByLabelText('PIN inicial (6 dígitos)'), '123456');
    await userEvent.click(screen.getByRole('button', { name: 'Cadastrar cliente' }));
    await vi.waitFor(() => expect(onSubmit).toHaveBeenCalled());
    expect(onSubmit).toHaveBeenCalledWith({
      name: 'Ana Silva',
      modality: 'CONSULTORIA',
      pin: '123456',
    });
  });

  it('shows the plan limit message with the limit and a link to the plans (RN36)', async () => {
    setup.http.post.mockRejectedValue(
      new HttpError({
        type: 'about:blank',
        title: 'Conflict',
        status: 409,
        code: 'PLAN_LIMIT_REACHED',
        plan: 'FREE',
        limit: 5,
        activeCount: 5,
      }),
    );
    const nav = fakeNav();
    const { container } = renderWithQuery(
      setup.container,
      <ClientNewPage container={setup.container} nav={nav} />,
    );
    await userEvent.type(screen.getByLabelText('Nome'), 'Sexto');
    await userEvent.selectOptions(screen.getByLabelText('Modalidade'), 'PRESENCIAL');
    await userEvent.click(screen.getByRole('button', { name: 'Cadastrar cliente' }));
    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent('Limite do plano atingido');
    expect(alert).toHaveTextContent('Seu plano FREE permite até 5 clientes ativos.');
    expect(screen.getByRole('link', { name: 'Conhecer os planos' })).toHaveAttribute(
      'href',
      '/#planos',
    );
    expect(nav.toDetail).not.toHaveBeenCalled();
    expect(setup.http.post).toHaveBeenCalledWith(
      '/v1/clients',
      { name: 'Sexto', modality: 'PRESENCIAL' },
      expect.objectContaining({ idempotencyKey: expect.any(String) }),
    );
    await expectNoA11yViolations(container);
  });

  it('the edit form sends the version and clears an emptied field', async () => {
    const onSubmit = vi.fn().mockResolvedValue(undefined);
    renderWithQuery(
      setup.container,
      <ClientForm
        mode="edit"
        telemetry={setup.container.telemetry}
        client={sampleClient({ version: 4 })}
        onSubmit={onSubmit}
        onCancel={() => undefined}
      />,
    );
    expect(screen.queryByLabelText('Modalidade')).not.toBeInTheDocument();
    await userEvent.clear(screen.getByLabelText('Objetivo'));
    await userEvent.click(screen.getByRole('button', { name: 'Salvar alterações' }));
    await vi.waitFor(() => expect(onSubmit).toHaveBeenCalled());
    expect(onSubmit).toHaveBeenCalledWith({
      name: 'Ana Silva',
      phone: '+55 11 99999-0000',
      birthDate: '1990-05-20',
      sex: 'FEMALE',
      goal: null,
      paymentStatus: 'CURRENT',
      version: 4,
    });
  });

  it('updates the paymentStatus when changed to OVERDUE', async () => {
    const onSubmit = vi.fn().mockResolvedValue(undefined);
    renderWithQuery(
      setup.container,
      <ClientForm
        mode="edit"
        telemetry={setup.container.telemetry}
        client={sampleClient({ paymentStatus: 'CURRENT', version: 2 })}
        onSubmit={onSubmit}
        onCancel={() => undefined}
      />,
    );
    const select = screen.getByLabelText('Situação financeira');
    expect(select).toHaveValue('CURRENT');
    await userEvent.selectOptions(select, 'OVERDUE');
    await userEvent.click(screen.getByRole('button', { name: 'Salvar alterações' }));
    await vi.waitFor(() => expect(onSubmit).toHaveBeenCalled());
    expect(onSubmit).toHaveBeenCalledWith(
      expect.objectContaining({
        paymentStatus: 'OVERDUE',
        version: 2,
      }),
    );
  });
});
