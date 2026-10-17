import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { HttpError } from '../../services/http.ts';
import { expectNoA11yViolations } from '../../test/axe.ts';
import { UsersPage } from './UsersPage.tsx';
import { makeTestContainer, platformUser, renderWithQuery } from './test-support.tsx';

const user = {
  id: '6f1c2e3a-5b7d-4c8e-9f0a-1b2c3d4e5f60',
  email: 'admin@example.com',
  name: 'Admin',
  mfaEnabled: true,
  roleKeys: ['PLATFORM_ADMIN'],
  tenantId: null,
  createdAt: '2026-10-01T10:00:00.000Z',
  memberships: [
    {
      id: '6f1c2e3a-5b7d-4c8e-9f0a-1b2c3d4e5f80',
      roleKey: 'PLATFORM_ADMIN',
      createdAt: '2026-10-01T10:00:00.000Z',
    },
  ],
};

let container: ReturnType<typeof makeTestContainer>;

beforeEach(() => {
  container = makeTestContainer();
  container.authStore.getState().setSession('tok', 900, platformUser);
});

describe('UsersPage', () => {
  it('lists the users with their platform roles', async () => {
    container.get.mockResolvedValue({ items: [user], nextCursor: null });
    const { container: el } = renderWithQuery(container, <UsersPage />);
    expect(await screen.findByText('Admin')).toBeInTheDocument();
    expect(screen.getByText('PLATFORM_ADMIN')).toBeInTheDocument();
    await expectNoA11yViolations(el);
  });

  it('shows the empty state', async () => {
    container.get.mockResolvedValue({ items: [], nextCursor: null });
    renderWithQuery(container, <UsersPage />);
    expect(await screen.findByText('Nenhum usuário encontrado')).toBeInTheDocument();
  });

  it('validates the create form locally and then creates the user', async () => {
    container.get.mockResolvedValue({ items: [], nextCursor: null });
    container.post.mockResolvedValue(user);
    renderWithQuery(container, <UsersPage />);
    await userEvent.click(await screen.findByRole('button', { name: 'Novo usuário' }));
    const dialog = await screen.findByRole('dialog', { hidden: true });
    await userEvent.type(within(dialog).getByLabelText(/^Nome/), 'Novo Admin');
    await userEvent.type(within(dialog).getByLabelText(/^E-mail/), 'not-an-email');
    await userEvent.type(within(dialog).getByLabelText(/^Senha inicial/), 'Password-12345');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Salvar', hidden: true }));
    const email = within(dialog).getByLabelText(/^E-mail/);
    await vi.waitFor(() => expect(email).toHaveFocus());
    expect(email).toHaveAccessibleDescription('Informe um e-mail válido.');
    expect(container.post).not.toHaveBeenCalled();
    await userEvent.clear(within(dialog).getByLabelText(/^E-mail/));
    await userEvent.type(within(dialog).getByLabelText(/^E-mail/), 'novo@example.com');
    await userEvent.selectOptions(within(dialog).getByLabelText('Papel'), 'PLATFORM_ADMIN');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Salvar', hidden: true }));
    await vi.waitFor(() =>
      expect(container.post).toHaveBeenCalledWith(
        '/v1/admin/users',
        {
          name: 'Novo Admin',
          email: 'novo@example.com',
          password: 'Password-12345',
          roleKey: 'PLATFORM_ADMIN',
        },
        expect.anything(),
      ),
    );
    expect(container.uiStore.getState().toasts[0]?.message).toBe('Usuário criado.');
  });

  it('shows the last-admin message on 409', async () => {
    container.get.mockResolvedValue({ items: [user], nextCursor: null });
    container.del.mockRejectedValue(
      new HttpError({ type: 'about:blank', title: 'x', status: 409, code: 'CONFLICT' }),
    );
    renderWithQuery(container, <UsersPage />);
    await userEvent.click(
      await screen.findByRole('button', { name: /Remover papel PLATFORM_ADMIN/ }),
    );
    const dialog = await screen.findByRole('dialog', { hidden: true });
    await userEvent.click(
      within(dialog).getByRole('button', { name: 'Remover papel', hidden: true }),
    );
    expect(await within(dialog).findByRole('alert')).toHaveTextContent(
      'Não é possível remover o último administrador da plataforma.',
    );
    expect(container.del).toHaveBeenCalledWith(
      `/v1/admin/users/${user.id}/memberships/${user.memberships[0]!.id}`,
    );
  });
});
