import { screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it } from 'vitest';
import { HttpError } from '../../../services/http.ts';
import { expectNoA11yViolations } from '../../../test/axe.ts';
import { fakeContainer, renderWithQuery, sampleClient } from '../testing.tsx';
import { EntitlementsTab } from './EntitlementsTab.tsx';

let setup: ReturnType<typeof fakeContainer>;

beforeEach(() => {
  setup = fakeContainer();
});

describe('EntitlementsTab (RN29, RN30)', () => {
  it('shows two switches and saves a toggle', async () => {
    const client = sampleClient();
    setup.http.put.mockResolvedValue(
      sampleClient({ entitlements: { POSTURE_ASSESSMENT: true, SKINFOLD_ASSESSMENT: true } }),
    );
    const { container } = renderWithQuery(
      setup.container,
      <EntitlementsTab container={setup.container} client={client} />,
    );
    const posture = screen.getByRole('switch', { name: 'Avaliação postural' });
    const skinfold = screen.getByRole('switch', { name: 'Dobras cutâneas (composição corporal)' });
    expect(posture).toHaveAttribute('aria-checked', 'false');
    expect(skinfold).toHaveAttribute('aria-checked', 'true');
    await userEvent.click(posture);
    expect(setup.http.put).toHaveBeenCalledWith(
      `/v1/clients/${client.id}/entitlements`,
      { entitlements: { POSTURE_ASSESSMENT: true } },
      expect.anything(),
    );
    expect(setup.container.uiStore.getState().toasts[0]?.message).toBe('Direitos atualizados.');
    expect(screen.getByText(/Desligar não apaga avaliações já feitas/)).toBeInTheDocument();
    await expectNoA11yViolations(container);
  });

  it('reports a failure with a toast and keeps the value', async () => {
    setup.http.put.mockRejectedValue(
      new HttpError({ type: 'about:blank', title: 'x', status: 403, code: 'FORBIDDEN' }),
    );
    renderWithQuery(
      setup.container,
      <EntitlementsTab container={setup.container} client={sampleClient()} />,
    );
    await userEvent.click(screen.getByRole('switch', { name: 'Avaliação postural' }));
    expect(setup.container.uiStore.getState().toasts[0]).toMatchObject({
      kind: 'error',
      message: 'Você não tem permissão para esta ação.',
    });
    expect(screen.getByRole('switch', { name: 'Avaliação postural' })).toHaveAttribute(
      'aria-checked',
      'false',
    );
  });
});
