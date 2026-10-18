import { screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { HttpError } from '../../services/http.ts';
import { expectNoA11yViolations } from '../../test/axe.ts';
import { ConfigPage, parseConfigForm } from './ConfigPage.tsx';
import { makeTestContainer, platformUser, renderWithQuery } from './test-support.tsx';

const config = {
  planLimits: { FREE: 5, START: 20, PRO: 60, STUDIO: null },
  termsVersion: '2026-10',
  planPrices: { FREE: 0, START: 4990, PRO: null, STUDIO: null },
};

const NO_PRICES = { FREE: '', START: '', PRO: '', STUDIO: '' };

let container: ReturnType<typeof makeTestContainer>;

beforeEach(() => {
  container = makeTestContainer();
  container.authStore.getState().setSession('tok', 900, platformUser);
});

describe('parseConfigForm', () => {
  it('maps an empty limit to null and rejects a negative one', () => {
    expect(
      parseConfigForm({ FREE: '5', START: '', PRO: '60', STUDIO: '' }, '2026-10', NO_PRICES),
    ).toEqual({
      ok: true,
      data: {
        planLimits: { FREE: 5, START: null, PRO: 60, STUDIO: null },
        termsVersion: '2026-10',
        planPrices: { FREE: null, START: null, PRO: null, STUDIO: null },
      },
    });
    expect(
      parseConfigForm({ FREE: '-1', START: '', PRO: '', STUDIO: '' }, '2026-10', NO_PRICES),
    ).toEqual({
      ok: false,
      errors: { FREE: 'Informe um número inteiro maior ou igual a zero.' },
    });
    expect(parseConfigForm({ FREE: '', START: '', PRO: '', STUDIO: '' }, ' ', NO_PRICES)).toEqual({
      ok: false,
      errors: { termsVersion: 'Informe a versão dos termos.' },
    });
  });

  it('RN43: reads the prices in pt-BR reais and sends centavos', () => {
    const result = parseConfigForm(NO_PRICES, '2026-10', {
      FREE: '0',
      START: '49,90',
      PRO: '1.234,56',
      STUDIO: '',
    });
    expect(result).toEqual({
      ok: true,
      data: {
        planLimits: { FREE: null, START: null, PRO: null, STUDIO: null },
        termsVersion: '2026-10',
        planPrices: { FREE: 0, START: 4990, PRO: 123_456, STUDIO: null },
      },
    });
  });

  it('RN43: gives a field error for a negative, a too large, and an invalid price', () => {
    expect(
      parseConfigForm(NO_PRICES, '2026-10', {
        FREE: '-1',
        START: '100.000,01',
        PRO: '49.90',
        STUDIO: '100.000,00',
      }),
    ).toEqual({
      ok: false,
      errors: {
        'price.FREE': 'O preço não pode ser negativo.',
        'price.START': 'O preço máximo é R$ 100.000,00.',
        'price.PRO': 'Informe um valor em reais, por exemplo 49,90 ou 1.234,56.',
      },
    });
  });
});

describe('ConfigPage', () => {
  it('loads the limits and saves a new value (RN37)', async () => {
    container.get.mockResolvedValue(config);
    container.put.mockResolvedValue({ ...config, planLimits: { ...config.planLimits, FREE: 7 } });
    const { container: el } = renderWithQuery(container, <ConfigPage />);
    const free = await screen.findByLabelText('Grátis');
    expect(free).toHaveValue('5');
    expect(screen.getByLabelText('Estúdio')).toHaveValue('');
    await expectNoA11yViolations(el);
    await userEvent.clear(free);
    await userEvent.type(free, '-3');
    await userEvent.click(screen.getByRole('button', { name: 'Salvar' }));
    // The focus moves to the invalid field; its error is its description, not a live region.
    await vi.waitFor(() => expect(free).toHaveFocus());
    expect(free).toHaveAccessibleDescription(/maior ou igual a zero/);
    expect(container.put).not.toHaveBeenCalled();
    await userEvent.clear(free);
    await userEvent.type(free, '7');
    await userEvent.click(screen.getByRole('button', { name: 'Salvar' }));
    await vi.waitFor(() =>
      expect(container.put).toHaveBeenCalledWith(
        '/v1/admin/config',
        {
          planLimits: { FREE: 7, START: 20, PRO: 60, STUDIO: null },
          termsVersion: '2026-10',
          planPrices: config.planPrices,
        },
        expect.anything(),
      ),
    );
    expect(container.uiStore.getState().toasts[0]?.message).toBe('Configuração salva.');
  });

  it('P2-W18: names the plans in pt-BR, not with the plan codes', async () => {
    container.get.mockResolvedValue(config);
    renderWithQuery(container, <ConfigPage />);
    await screen.findByLabelText('Grátis');
    const labels = Array.from(document.querySelectorAll('label')).map((l) => l.textContent ?? '');
    expect(labels.filter((text) => /\b(FREE|START|PRO|STUDIO)\b/.test(text))).toEqual([]);
    for (const name of ['Grátis', 'Inicial', 'Profissional', 'Estúdio']) {
      expect(screen.getByLabelText(name)).toBeInTheDocument();
      expect(screen.getByLabelText(`Preço do plano ${name} (R$)`)).toBeInTheDocument();
    }
  });

  it('RN43: shows the prices in reais, refuses a negative price, and saves the new prices', async () => {
    container.get.mockResolvedValue(config);
    const saved = { ...config, planPrices: { FREE: 0, START: 5990, PRO: 123_456, STUDIO: null } };
    container.put.mockResolvedValue(saved);
    const { container: el } = renderWithQuery(container, <ConfigPage />);
    const start = await screen.findByLabelText('Preço do plano Inicial (R$)');
    expect(screen.getByLabelText('Preço do plano Grátis (R$)')).toHaveValue('0,00');
    expect(start).toHaveValue('49,90');
    const pro = screen.getByLabelText('Preço do plano Profissional (R$)');
    expect(pro).toHaveValue('');
    expect(pro).toHaveAccessibleDescription(/a definir/);
    await expectNoA11yViolations(el);

    await userEvent.clear(start);
    await userEvent.type(start, '-5');
    await userEvent.click(screen.getByRole('button', { name: 'Salvar' }));
    await vi.waitFor(() => expect(start).toHaveFocus());
    expect(start).toHaveAttribute('aria-invalid', 'true');
    expect(start).toHaveAccessibleDescription('O preço não pode ser negativo.');
    expect(container.put).not.toHaveBeenCalled();

    await userEvent.clear(start);
    await userEvent.type(start, '100.000,01');
    await userEvent.click(screen.getByRole('button', { name: 'Salvar' }));
    await vi.waitFor(() =>
      expect(start).toHaveAccessibleDescription('O preço máximo é R$ 100.000,00.'),
    );
    expect(container.put).not.toHaveBeenCalled();

    await userEvent.clear(start);
    await userEvent.type(start, '59,9');
    await userEvent.type(pro, '1.234,56');
    await userEvent.click(screen.getByRole('button', { name: 'Salvar' }));
    await vi.waitFor(() =>
      expect(container.put).toHaveBeenCalledWith(
        '/v1/admin/config',
        expect.objectContaining({
          planPrices: { FREE: 0, START: 5990, PRO: 123_456, STUDIO: null },
        }),
        expect.anything(),
      ),
    );
    // The form shows the saved values in the pt-BR format.
    await vi.waitFor(() => expect(start).toHaveValue('59,90'));
    expect(pro).toHaveValue('1.234,56');
  });

  it('RN43: shows a refused price of the API as a form error, not as a hidden field error', async () => {
    container.get.mockResolvedValue(config);
    container.put.mockRejectedValue(
      new HttpError({
        type: 'about:blank',
        title: 'Bad Request',
        status: 400,
        code: 'VALIDATION_FAILED',
        errors: [{ path: 'planPrices.START', message: 'Too big' }],
      }),
    );
    renderWithQuery(container, <ConfigPage />);
    await screen.findByLabelText('Preço do plano Inicial (R$)');
    await userEvent.click(screen.getByRole('button', { name: 'Salvar' }));
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Informe um valor em reais, por exemplo 49,90 ou 1.234,56.',
    );
  });
});
