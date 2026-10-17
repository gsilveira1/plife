import { screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { expectNoA11yViolations } from '../../test/axe.ts';
import { ConfigPage, parseConfigForm } from './ConfigPage.tsx';
import { makeTestContainer, platformUser, renderWithQuery } from './test-support.tsx';

const config = {
  planLimits: { FREE: 5, START: 20, PRO: 60, STUDIO: null },
  termsVersion: '2026-10',
};

let container: ReturnType<typeof makeTestContainer>;

beforeEach(() => {
  container = makeTestContainer();
  container.authStore.getState().setSession('tok', 900, platformUser);
});

describe('parseConfigForm', () => {
  it('maps an empty limit to null and rejects a negative one', () => {
    expect(parseConfigForm({ FREE: '5', START: '', PRO: '60', STUDIO: '' }, '2026-10')).toEqual({
      ok: true,
      data: {
        planLimits: { FREE: 5, START: null, PRO: 60, STUDIO: null },
        termsVersion: '2026-10',
      },
    });
    expect(parseConfigForm({ FREE: '-1', START: '', PRO: '', STUDIO: '' }, '2026-10')).toEqual({
      ok: false,
      errors: { FREE: 'Informe um número inteiro maior ou igual a zero.' },
    });
    expect(parseConfigForm({ FREE: '', START: '', PRO: '', STUDIO: '' }, ' ')).toEqual({
      ok: false,
      errors: { termsVersion: 'Informe a versão dos termos.' },
    });
  });
});

describe('ConfigPage', () => {
  it('loads the limits and saves a new value (RN37)', async () => {
    container.get.mockResolvedValue(config);
    container.put.mockResolvedValue({ ...config, planLimits: { ...config.planLimits, FREE: 7 } });
    const { container: el } = renderWithQuery(container, <ConfigPage />);
    const free = await screen.findByLabelText('FREE');
    expect(free).toHaveValue('5');
    expect(screen.getByLabelText('STUDIO')).toHaveValue('');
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
        { planLimits: { FREE: 7, START: 20, PRO: 60, STUDIO: null }, termsVersion: '2026-10' },
        expect.anything(),
      ),
    );
    expect(container.uiStore.getState().toasts[0]?.message).toBe('Configuração salva.');
  });
});
