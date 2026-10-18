import { StrictMode } from 'react';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ConfirmRegistration } from './ConfirmRegistration.tsx';
import { createAuthStore } from '../../stores/authStore.ts';
import { HttpError, NetworkError, type HttpClient } from '../../services/http.ts';
import { noopTelemetry } from '../../services/telemetry.ts';
import type { Container } from '../../services/container.ts';
import { expectNoA11yViolations } from '../../test/axe.ts';

const user = {
  id: '6f1c2e3a-5b7d-4c8e-9f0a-1b2c3d4e5f60',
  email: 'ana@example.com',
  name: 'Ana',
  mfaEnabled: false,
  memberships: [],
  permissions: ['client:read'],
  tenantId: '6f1c2e3a-5b7d-4c8e-9f0a-1b2c3d4e5f61',
};
const TOKEN = 'a'.repeat(43);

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

describe('ConfirmRegistration (S8)', () => {
  it('sends the token one time, stores the session, and opens the trainer area', async () => {
    post.mockResolvedValue({ accessToken: 'tok', expiresIn: 900, user });
    const onSuccess = vi.fn();
    render(
      <StrictMode>
        <ConfirmRegistration container={container} token={TOKEN} onSuccess={onSuccess} />
      </StrictMode>,
    );
    expect(screen.getByRole('status')).toHaveTextContent('Confirmando seu cadastro…');
    await vi.waitFor(() => expect(onSuccess).toHaveBeenCalledTimes(1));
    expect(post).toHaveBeenCalledTimes(1);
    expect(post).toHaveBeenCalledWith(
      '/v1/auth/register/confirm',
      { token: TOKEN },
      expect.objectContaining({ anonymous: true }),
    );
    const state = container.authStore.getState();
    expect(state.status).toBe('authenticated');
    expect(state.accessToken).toBe('tok');
    expect(state.user?.email).toBe('ana@example.com');
  });

  it('shows a pt-BR error with a link to register again for a bad token', async () => {
    post.mockRejectedValue(
      new HttpError({
        type: 'about:blank',
        title: 'Not Found',
        status: 404,
        code: 'REGISTRATION_TOKEN_INVALID',
      }),
    );
    const onSuccess = vi.fn();
    const { container: el } = render(
      <ConfirmRegistration container={container} token={TOKEN} onSuccess={onSuccess} />,
    );
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Este link de confirmação não vale mais.',
    );
    expect(screen.getByRole('link', { name: 'Fazer o cadastro de novo' })).toHaveAttribute(
      'href',
      '/register',
    );
    expect(onSuccess).not.toHaveBeenCalled();
    await expectNoA11yViolations(el);
  });

  it('shows the error without a call when the link has no token', () => {
    render(<ConfirmRegistration container={container} token={null} onSuccess={() => undefined} />);
    expect(screen.getByRole('alert')).toHaveTextContent('Este link de confirmação não vale mais.');
    expect(post).not.toHaveBeenCalled();
  });

  it('offers a retry after a network error', async () => {
    post
      .mockRejectedValueOnce(new NetworkError(new TypeError('offline')))
      .mockResolvedValueOnce({ accessToken: 'tok', expiresIn: 900, user });
    const onSuccess = vi.fn();
    render(<ConfirmRegistration container={container} token={TOKEN} onSuccess={onSuccess} />);
    expect(await screen.findByRole('alert')).toHaveTextContent('Sem conexão com o servidor.');
    await userEvent.click(screen.getByRole('button', { name: 'Tentar novamente' }));
    await vi.waitFor(() => expect(onSuccess).toHaveBeenCalledTimes(1));
    expect(post).toHaveBeenCalledTimes(2);
  });
});
