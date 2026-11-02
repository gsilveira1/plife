import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { HttpError } from '../../services/http.ts';
import { expectNoA11yViolations } from '../../test/axe.ts';
import { TenantsPage } from './TenantsPage.tsx';
import { makeTestContainer, platformUser, renderWithQuery } from './test-support.tsx';

const tenant = {
  id: '6f1c2e3a-5b7d-4c8e-9f0a-1b2c3d4e5f70',
  name: 'Studio Demo',
  plan: 'PRO',
  activeClients: 3,
  memberCount: 1,
  createdAt: '2026-10-01T10:00:00.000Z',
};
const detail = {
  ...tenant,
  updatedAt: '2026-10-01T10:00:00.000Z',
  members: [
    {
      userId: '6f1c2e3a-5b7d-4c8e-9f0a-1b2c3d4e5f61',
      email: 'ana@example.com',
      name: 'Ana',
      mfaEnabled: false,
      roleKeys: ['TENANT_OWNER', 'TRAINER'],
      createdAt: '2026-10-01T10:00:00.000Z',
    },
  ],
};

let container: ReturnType<typeof makeTestContainer>;
const original = window.location;

beforeEach(() => {
  container = makeTestContainer();
  container.authStore.getState().setSession('tok', 900, platformUser);
});

afterEach(() => {
  Object.defineProperty(window, 'location', {
    value: original,
    writable: true,
    configurable: true,
  });
});

function mockList(items: unknown[], nextCursor: string | null = null) {
  container.get.mockImplementation((path: string) =>
    path.startsWith('/v1/admin/tenants?') || path === '/v1/admin/tenants'
      ? Promise.resolve({ items, nextCursor })
      : Promise.resolve(detail),
  );
}

describe('TenantsPage', () => {
  it('lists the tenants and filters by search and plan', async () => {
    mockList([tenant], 'c2');
    const { container: el } = renderWithQuery(container, <TenantsPage />);
    expect(await screen.findByText('Studio Demo')).toBeInTheDocument();
    expect(screen.getByText(/Clientes ativos: 3/)).toBeInTheDocument();
    await expectNoA11yViolations(el);
    await userEvent.type(screen.getByLabelText('Buscar'), 'demo');
    await userEvent.selectOptions(screen.getByLabelText('Plano'), 'PRO');
    await userEvent.click(screen.getByRole('button', { name: 'Buscar' }));
    await vi.waitFor(() =>
      expect(container.get).toHaveBeenCalledWith(
        '/v1/admin/tenants?q=demo&plan=PRO',
        expect.anything(),
      ),
    );
    await userEvent.click(screen.getByRole('button', { name: 'Carregar mais' }));
    await vi.waitFor(() =>
      expect(container.get).toHaveBeenCalledWith(
        '/v1/admin/tenants?q=demo&plan=PRO&cursor=c2',
        expect.anything(),
      ),
    );
  });

  it('shows the empty state and the error state', async () => {
    mockList([]);
    const first = renderWithQuery(container, <TenantsPage />);
    expect(await screen.findByText('Nenhum tenant encontrado')).toBeInTheDocument();
    first.unmount();
    container = makeTestContainer();
    container.authStore.getState().setSession('tok', 900, platformUser);
    container.get.mockRejectedValue(
      new HttpError({ type: 'about:blank', title: 'x', status: 500 }),
    );
    renderWithQuery(container, <TenantsPage />);
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Não foi possível carregar os dados.',
    );
  });

  it('opens the detail with members, then changes the plan with a reason', async () => {
    mockList([tenant]);
    container.put.mockResolvedValue({ ...detail, plan: 'START' });
    renderWithQuery(container, <TenantsPage />);
    await userEvent.click(await screen.findByRole('button', { name: 'Detalhes' }));
    const dialog = await screen.findByRole('dialog', { hidden: true });
    expect(await within(dialog).findByText('Ana')).toBeInTheDocument();
    expect(within(dialog).getByText(/TENANT_OWNER, TRAINER/)).toBeInTheDocument();
    await userEvent.click(
      within(dialog).getByRole('button', { name: 'Alterar plano', hidden: true }),
    );
    const planDialog = await screen.findByRole('dialog', { hidden: true });
    await userEvent.selectOptions(within(planDialog).getByLabelText('Plano'), 'START');
    await userEvent.type(within(planDialog).getByLabelText(/Motivo/), 'ab');
    await userEvent.click(within(planDialog).getByRole('button', { name: 'Salvar', hidden: true }));
    expect(await within(planDialog).findByRole('alert')).toHaveTextContent(
      'Descreva o motivo com pelo menos 3 caracteres.',
    );
    expect(container.put).not.toHaveBeenCalled();
    await userEvent.type(within(planDialog).getByLabelText(/Motivo/), 'c');
    await userEvent.click(within(planDialog).getByRole('button', { name: 'Salvar', hidden: true }));
    await vi.waitFor(() =>
      expect(container.put).toHaveBeenCalledWith(
        `/v1/admin/tenants/${tenant.id}/plan`,
        { plan: 'START', reason: 'abc' },
        expect.anything(),
      ),
    );
    expect(container.uiStore.getState().toasts[0]?.message).toBe('Plano alterado para START.');
  });

  it('access with reason stores the impersonation and opens the trainer area', async () => {
    mockList([tenant]);
    const expiresAt = new Date(Date.now() + 30 * 60_000).toISOString();
    container.post.mockResolvedValue({
      accessToken: 'imp-tok',
      expiresIn: 1800,
      auditId: '6f1c2e3a-5b7d-4c8e-9f0a-1b2c3d4e5f71',
      tenantId: tenant.id,
      tenantName: tenant.name,
      expiresAt,
    });
    const assign = vi.fn();
    Object.defineProperty(window, 'location', {
      value: { ...original, assign },
      writable: true,
      configurable: true,
    });
    renderWithQuery(container, <TenantsPage />);
    await userEvent.click(await screen.findByRole('button', { name: 'Detalhes' }));
    await userEvent.click(
      await screen.findByRole('button', { name: 'Acessar com motivo', hidden: true }),
    );
    const dialog = await screen.findByRole('dialog', { hidden: true });
    await userEvent.type(within(dialog).getByLabelText(/Motivo/), 'curto');
    await userEvent.click(
      within(dialog).getByRole('button', { name: 'Entrar no tenant', hidden: true }),
    );
    expect(await within(dialog).findByRole('alert')).toHaveTextContent('pelo menos 10 caracteres');
    await userEvent.clear(within(dialog).getByLabelText(/Motivo/));
    await userEvent.type(within(dialog).getByLabelText(/Motivo/), 'Suporte ao chamado 123');
    await userEvent.click(
      within(dialog).getByRole('button', { name: 'Entrar no tenant', hidden: true }),
    );
    await vi.waitFor(() => expect(assign).toHaveBeenCalledWith('/app/clients'));
    expect(container.post).toHaveBeenCalledWith(
      `/v1/admin/tenants/${tenant.id}/access`,
      { reason: 'Suporte ao chamado 123' },
      expect.anything(),
    );
    const state = container.authStore.getState();
    expect(state.accessToken).toBe('imp-tok');
    expect(state.impersonation).toEqual({
      tenantId: tenant.id,
      tenantName: 'Studio Demo',
      reason: 'Suporte ao chamado 123',
      expiresAt,
      auditId: '6f1c2e3a-5b7d-4c8e-9f0a-1b2c3d4e5f71',
    });
    expect(state.can('client:read:tenant')).toBe(true);
  });

  it('hides the manage actions from a support user', async () => {
    mockList([tenant]);
    container.authStore.getState().setSession('tok', 900, {
      ...platformUser,
      permissions: ['platform:tenants:read', 'platform:tenants:impersonate'],
    });
    renderWithQuery(container, <TenantsPage />);
    await userEvent.click(await screen.findByRole('button', { name: 'Detalhes' }));
    const dialog = await screen.findByRole('dialog', { hidden: true });
    expect(
      within(dialog).queryByRole('button', { name: 'Alterar plano', hidden: true }),
    ).toBeNull();
    expect(
      within(dialog).getByRole('button', { name: 'Acessar com motivo', hidden: true }),
    ).toBeInTheDocument();
  });

  it('allows overriding the paid WhatsApp feature for a tenant with a reason', async () => {
    mockList([{ ...tenant, plan: 'START', whatsappEnabled: false, whatsappOverride: null }]);
    container.put.mockResolvedValue({
      tenantId: tenant.id,
      plan: 'START',
      planIncluded: false,
      override: true,
      enabled: true,
      instanceId: null,
      externalRef: `tenant_${tenant.id}`,
      instanceStatus: null,
      phoneMasked: null,
      botPublished: false,
      updatedAt: '2026-10-01T10:00:00.000Z',
    });
    renderWithQuery(container, <TenantsPage />);
    await userEvent.click(await screen.findByRole('button', { name: 'Detalhes' }));
    const dialog = await screen.findByRole('dialog', { hidden: true });
    expect(within(dialog).getByText('Inativo')).toBeInTheDocument();
    await userEvent.click(
      within(dialog).getByRole('button', { name: 'Gerenciar WhatsApp', hidden: true }),
    );
    const whatsappDialog = await screen.findByRole('dialog', { hidden: true });
    await userEvent.selectOptions(
      within(whatsappDialog).getByLabelText('Regra de liberação do WhatsApp'),
      'enable',
    );
    await userEvent.type(
      within(whatsappDialog).getByLabelText(/Motivo/),
      'Add-on contratado pelo cliente',
    );
    await userEvent.click(
      within(whatsappDialog).getByRole('button', { name: 'Salvar', hidden: true }),
    );
    await vi.waitFor(() =>
      expect(container.put).toHaveBeenCalledWith(
        `/v1/admin/tenants/${tenant.id}/whatsapp`,
        { enabled: true, reason: 'Add-on contratado pelo cliente' },
        expect.anything(),
      ),
    );
    expect(container.uiStore.getState().toasts[0]?.message).toBe(
      'Configuração de WhatsApp do tenant atualizada.',
    );
  });
});
