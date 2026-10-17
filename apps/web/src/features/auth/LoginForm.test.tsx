import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { LoginForm } from './LoginForm.tsx';
import { createAuthStore } from '../../stores/authStore.ts';
import { HttpError, type HttpClient } from '../../services/http.ts';
import { noopTelemetry } from '../../services/telemetry.ts';
import type { Container } from '../../services/container.ts';
import { expectNoA11yViolations } from '../../test/axe.ts';

const user = {
  id: '6f1c2e3a-5b7d-4c8e-9f0a-1b2c3d4e5f60',
  email: 'ana@example.com',
  name: 'Ana',
  mfaEnabled: true,
  memberships: [],
  permissions: [],
  tenantId: null,
};

let post: ReturnType<typeof vi.fn>;
let container: Container;

beforeEach(() => {
  post = vi.fn();
  const http = { post } as unknown as HttpClient;
  const telemetry = noopTelemetry();
  container = {
    http,
    telemetry,
    authStore: createAuthStore({ http: () => http, telemetry: () => telemetry }),
  } as unknown as Container;
});

describe('LoginForm', () => {
  it('validates locally before calling the API', async () => {
    const { container: el } = render(
      <LoginForm container={container} onSuccess={() => undefined} />,
    );
    await userEvent.click(screen.getByRole('button', { name: 'Entrar' }));
    expect(await screen.findAllByRole('alert')).toHaveLength(2);
    expect(post).not.toHaveBeenCalled();
    await expectNoA11yViolations(el);
  });

  it('shows the API error in pt-BR', async () => {
    post.mockRejectedValue(
      new HttpError({ type: 'about:blank', title: 'x', status: 401, code: 'CREDENTIALS_INVALID' }),
    );
    render(<LoginForm container={container} onSuccess={() => undefined} />);
    await userEvent.type(screen.getByLabelText('E-mail'), 'ana@example.com');
    await userEvent.type(screen.getByLabelText('Senha'), 'wrong-password');
    await userEvent.click(screen.getByRole('button', { name: 'Entrar' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('E-mail ou senha incorretos.');
  });

  it('moves to the MFA step and completes the login', async () => {
    const onSuccess = vi.fn();
    post
      .mockResolvedValueOnce({ mfaRequired: true, mfaToken: 'mfa' })
      .mockResolvedValueOnce({ accessToken: 'tok', expiresIn: 900, user });
    render(<LoginForm container={container} onSuccess={onSuccess} />);
    await userEvent.type(screen.getByLabelText('E-mail'), 'ana@example.com');
    await userEvent.type(screen.getByLabelText('Senha'), 'correct-password');
    await userEvent.click(screen.getByRole('button', { name: 'Entrar' }));
    expect(
      await screen.findByRole('heading', { name: 'Verificação em duas etapas' }),
    ).toBeInTheDocument();
    await userEvent.type(screen.getByLabelText('Código de verificação'), '123456');
    await userEvent.click(screen.getByRole('button', { name: 'Verificar' }));
    await vi.waitFor(() => expect(onSuccess).toHaveBeenCalled());
    expect(post).toHaveBeenLastCalledWith(
      '/v1/auth/mfa/verify',
      { mfaToken: 'mfa', code: '123456' },
      expect.anything(),
    );
  });
});
