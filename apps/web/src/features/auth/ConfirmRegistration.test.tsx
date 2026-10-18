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
const PASSWORD = 'Senha-forte-123';
const PREVIEW = '/v1/auth/register/preview';
const CONFIRM = '/v1/auth/register/confirm';

const notFound = () =>
  new HttpError({
    type: 'about:blank',
    title: 'Not Found',
    status: 404,
    code: 'REGISTRATION_TOKEN_INVALID',
  });

let post: ReturnType<typeof vi.fn>;
let container: Container;
/** The answers of the fake API for each path, in order. */
let answers: Record<string, (() => Promise<unknown>)[]>;

beforeEach(() => {
  answers = {
    [PREVIEW]: [async () => ({ email: 'ana@example.com' })],
    [CONFIRM]: [async () => ({ accessToken: 'tok', expiresIn: 900, user })],
  };
  post = vi.fn((path: string) => {
    const queue = answers[path] ?? [];
    const next = queue.length > 1 ? queue.shift()! : queue[0];
    if (!next) throw new Error(`no answer for ${path}`);
    return next();
  });
  const http = { post } as unknown as HttpClient;
  const telemetry = noopTelemetry();
  container = {
    http,
    telemetry,
    authStore: createAuthStore({ http: () => http, telemetry: () => telemetry }),
  } as unknown as Container;
});

function renderPage(token: string | null = TOKEN) {
  const onSuccess = vi.fn();
  const onTokenSpent = vi.fn();
  const view = render(
    <StrictMode>
      <ConfirmRegistration
        container={container}
        token={token}
        onSuccess={onSuccess}
        onTokenSpent={onTokenSpent}
      />
    </StrictMode>,
  );
  return { ...view, onSuccess, onTokenSpent };
}

const calls = (path: string) => post.mock.calls.filter(([called]) => called === path);

describe('ConfirmRegistration (S8, wave C)', () => {
  it('P2-S4: when it opens, sends only the preview, then shows the e-mail and the password form', async () => {
    const { container: el } = renderPage();
    const password = await screen.findByLabelText('Senha');
    expect(screen.getByText('ana@example.com')).toBeInTheDocument();
    expect(calls(PREVIEW)).toHaveLength(1);
    expect(calls(PREVIEW)[0]?.[1]).toEqual({ token: TOKEN });
    expect(calls(CONFIRM)).toHaveLength(0);
    expect(password).toHaveAttribute('type', 'password');
    expect(password).toHaveAttribute('name', 'password');
    expect(password).toHaveAttribute('autocomplete', 'new-password');
    expect(password).toBeRequired();
    expect(password).toHaveAccessibleDescription(/Use de 10 a 128 caracteres/);
    // The password manager saves the password for this e-mail.
    const username = el.querySelector<HTMLInputElement>('input[autocomplete="username"]');
    expect(username?.value).toBe('ana@example.com');
    expect(screen.getByRole('button', { name: 'Mostrar senha' })).toHaveAttribute(
      'aria-pressed',
      'false',
    );
    await expectNoA11yViolations(el);
  });

  it('a short password: no request, the field is invalid and focused, and the rules stay visible', async () => {
    renderPage();
    const password = await screen.findByLabelText('Senha');
    await userEvent.type(password, 'curta');
    await userEvent.click(screen.getByRole('button', { name: 'Criar minha conta' }));
    expect(password).toHaveAttribute('aria-invalid', 'true');
    expect(password).toHaveFocus();
    expect(password).toHaveAccessibleDescription(
      'A senha deve ter pelo menos 10 caracteres. Use de 10 a 128 caracteres. Uma frase longa é mais segura e fácil de lembrar.',
    );
    expect(calls(CONFIRM)).toHaveLength(0);
  });

  it('sends the token and the password together, shows the busy state, and opens the session', async () => {
    let release: () => void = () => undefined;
    answers[CONFIRM] = [
      () =>
        new Promise((resolve) => {
          release = () => resolve({ accessToken: 'tok', expiresIn: 900, user });
        }),
    ];
    const { onSuccess, onTokenSpent } = renderPage();
    await userEvent.type(await screen.findByLabelText('Senha'), PASSWORD);
    await userEvent.click(screen.getByRole('button', { name: 'Criar minha conta' }));
    const busy = await screen.findByRole('button', { name: /Criando sua conta/ });
    expect(busy).toHaveAttribute('aria-busy', 'true');
    release();
    await vi.waitFor(() => expect(onSuccess).toHaveBeenCalledTimes(1));
    expect(calls(CONFIRM)).toEqual([
      [CONFIRM, { token: TOKEN, password: PASSWORD }, expect.objectContaining({ anonymous: true })],
    ]);
    expect(onTokenSpent).toHaveBeenCalledTimes(1);
    const state = container.authStore.getState();
    expect(state.status).toBe('authenticated');
    expect(state.user?.email).toBe('ana@example.com');
  });

  it('a network error keeps the password and the button, and the same button tries again', async () => {
    answers[CONFIRM] = [
      async () => {
        throw new NetworkError(new TypeError('offline'));
      },
      async () => ({ accessToken: 'tok', expiresIn: 900, user }),
    ];
    const { onSuccess, onTokenSpent } = renderPage();
    const password = await screen.findByLabelText('Senha');
    await userEvent.type(password, PASSWORD);
    await userEvent.click(screen.getByRole('button', { name: 'Criar minha conta' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Sem conexão com o servidor.');
    expect(password).toHaveValue(PASSWORD);
    const retry = screen.getByRole('button', { name: 'Criar minha conta' });
    expect(retry).toHaveFocus();
    expect(onTokenSpent).not.toHaveBeenCalled();
    await userEvent.click(retry);
    await vi.waitFor(() => expect(onSuccess).toHaveBeenCalledTimes(1));
    expect(calls(CONFIRM)).toHaveLength(2);
  });

  it('a used token at the confirmation shows InvalidLink with the focus on its heading', async () => {
    answers[CONFIRM] = [
      async () => {
        throw notFound();
      },
    ];
    const { onSuccess, onTokenSpent, container: el } = renderPage();
    await userEvent.type(await screen.findByLabelText('Senha'), PASSWORD);
    await userEvent.click(screen.getByRole('button', { name: 'Criar minha conta' }));
    const heading = await screen.findByRole('heading', { name: 'Link de confirmação inválido' });
    expect(heading).toHaveFocus();
    expect(screen.getByRole('link', { name: 'Fazer o cadastro de novo' })).toHaveAttribute(
      'href',
      '/register',
    );
    expect(onSuccess).not.toHaveBeenCalled();
    expect(onTokenSpent).toHaveBeenCalledTimes(1);
    await expectNoA11yViolations(el);
  });

  it('a bad token at the preview shows InvalidLink with the focus on its heading, and no confirmation', async () => {
    answers[PREVIEW] = [
      async () => {
        throw notFound();
      },
    ];
    const { onTokenSpent } = renderPage();
    const heading = await screen.findByRole('heading', { name: 'Link de confirmação inválido' });
    expect(heading).toHaveFocus();
    expect(screen.queryByLabelText('Senha')).not.toBeInTheDocument();
    expect(calls(CONFIRM)).toHaveLength(0);
    expect(onTokenSpent).toHaveBeenCalledTimes(1);
  });

  it('a link with no token shows InvalidLink without a request', () => {
    renderPage(null);
    expect(screen.getByRole('heading', { name: 'Link de confirmação inválido' })).toHaveFocus();
    expect(post).not.toHaveBeenCalled();
  });

  it('P2-W9: a network error of the preview offers a retry that stays while it works', async () => {
    let release: () => void = () => undefined;
    answers[PREVIEW] = [
      async () => {
        throw new NetworkError(new TypeError('offline'));
      },
      () =>
        new Promise((resolve) => {
          release = () => resolve({ email: 'ana@example.com' });
        }),
    ];
    renderPage();
    expect(await screen.findByRole('alert')).toHaveTextContent('Sem conexão com o servidor.');
    const retry = screen.getByRole('button', { name: 'Tentar novamente' });
    await userEvent.click(retry);
    // The focused button stays in the page (busy) until the answer arrives.
    expect(retry).toBeInTheDocument();
    expect(retry).toHaveAttribute('aria-busy', 'true');
    release();
    expect(await screen.findByLabelText('Senha')).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Confirmação do cadastro' })).toHaveFocus();
  });
});
