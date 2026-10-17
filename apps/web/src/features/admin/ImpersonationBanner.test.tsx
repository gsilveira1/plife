import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ImpersonationBanner } from './ImpersonationBanner.tsx';
import { makeTestContainer, platformUser } from './test-support.tsx';
import { expectNoA11yViolations } from '../../test/axe.ts';

const info = {
  tenantId: '6f1c2e3a-5b7d-4c8e-9f0a-1b2c3d4e5f70',
  tenantName: 'Studio Demo',
  reason: 'Chamado 42',
  expiresAt: new Date(Date.now() + 30 * 60_000).toISOString(),
  auditId: '6f1c2e3a-5b7d-4c8e-9f0a-1b2c3d4e5f71',
};

let container: ReturnType<typeof makeTestContainer>;

beforeEach(() => {
  container = makeTestContainer();
});

describe('ImpersonationBanner', () => {
  it('renders nothing outside an impersonation', () => {
    container.authStore.getState().setSession('tok', 900, platformUser);
    render(<ImpersonationBanner />);
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it('shows the tenant and the reason, and ends the access on click', async () => {
    container.authStore.getState().setSession('tok', 900, platformUser);
    container.authStore.getState().enterImpersonation('imp', info);
    container.post.mockResolvedValue({ accessToken: 'tok2', expiresIn: 900, user: platformUser });
    const assign = vi.fn();
    const original = window.location;
    Object.defineProperty(window, 'location', {
      value: { ...original, assign },
      writable: true,
      configurable: true,
    });
    const { container: el } = render(<ImpersonationBanner />);
    expect(screen.getByRole('alert')).toHaveTextContent(
      'Acesso de suporte ao tenant Studio Demo, motivo: Chamado 42',
    );
    await expectNoA11yViolations(el);
    await userEvent.click(screen.getByRole('button', { name: 'Encerrar acesso' }));
    await vi.waitFor(() => expect(assign).toHaveBeenCalledWith('/admin/tenants'));
    expect(container.authStore.getState().impersonation).toBeNull();
    Object.defineProperty(window, 'location', {
      value: original,
      writable: true,
      configurable: true,
    });
  });
});
