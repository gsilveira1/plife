import { screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { expectNoA11yViolations } from '../../test/axe.ts';
import { AuditPage, validateFilters } from './AuditPage.tsx';
import { makeTestContainer, platformUser, renderWithQuery } from './test-support.tsx';

const entry = {
  id: '6f1c2e3a-5b7d-4c8e-9f0a-1b2c3d4e5fb0',
  tenantId: '6f1c2e3a-5b7d-4c8e-9f0a-1b2c3d4e5f70',
  actorType: 'USER',
  actorId: '6f1c2e3a-5b7d-4c8e-9f0a-1b2c3d4e5f60',
  action: 'admin.tenant.access',
  targetId: '6f1c2e3a-5b7d-4c8e-9f0a-1b2c3d4e5f70',
  reason: 'Chamado 42',
  traceId: null,
  createdAt: '2026-10-17T10:00:00.000Z',
};

let container: ReturnType<typeof makeTestContainer>;

beforeEach(() => {
  container = makeTestContainer();
  container.authStore.getState().setSession('tok', 900, platformUser);
});

describe('validateFilters', () => {
  it('rejects a tenant id that is not a UUID', () => {
    expect(validateFilters({ tenantId: 'abc', action: '', from: '', to: '' })).toEqual({
      ok: false,
      errors: { tenantId: 'Informe um id de tenant válido.' },
    });
  });

  it('passes the filters as query params', () => {
    const result = validateFilters({ tenantId: '', action: 'auth.login', from: '', to: '' });
    expect(result).toEqual({ ok: true, params: expect.objectContaining({ action: 'auth.login' }) });
  });
});

describe('AuditPage', () => {
  it('lists the rows, filters, and loads the next page', async () => {
    container.get.mockResolvedValue({ items: [entry], nextCursor: 'c2' });
    const { container: el } = renderWithQuery(container, <AuditPage />);
    expect(await screen.findByText('admin.tenant.access')).toBeInTheDocument();
    expect(screen.getByText('Chamado 42')).toBeInTheDocument();
    await expectNoA11yViolations(el);
    await userEvent.type(screen.getByLabelText('Ação'), 'admin.tenant.access');
    await userEvent.click(screen.getByRole('button', { name: 'Filtrar' }));
    await vi.waitFor(() =>
      expect(container.get).toHaveBeenCalledWith(
        '/v1/admin/audit?action=admin.tenant.access',
        expect.anything(),
      ),
    );
    await userEvent.click(screen.getByRole('button', { name: 'Carregar mais' }));
    await vi.waitFor(() =>
      expect(container.get).toHaveBeenCalledWith(
        '/v1/admin/audit?action=admin.tenant.access&cursor=c2',
        expect.anything(),
      ),
    );
  });

  it('shows the empty state', async () => {
    container.get.mockResolvedValue({ items: [], nextCursor: null });
    renderWithQuery(container, <AuditPage />);
    expect(await screen.findByText('Nenhum registro de auditoria')).toBeInTheDocument();
  });
});
