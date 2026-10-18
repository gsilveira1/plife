import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { ClientFlow } from './ClientFlow.tsx';
import { createAnamnesisDraftStore } from '../../stores/anamnesisDraftStore.ts';
import { createLinkSessionStore } from '../../stores/linkSessionStore.ts';
import { createWorkoutSessionStore } from '../../stores/workoutSessionStore.ts';
import { createSyncStore } from '../../stores/syncStore.ts';
import { createUiStore } from '../../stores/uiStore.ts';
import { HttpError, type HttpClient } from '../../services/http.ts';
import { noopTelemetry } from '../../services/telemetry.ts';
import { setContainer, type Container } from '../../services/container.ts';
import { expectNoA11yViolations } from '../../test/axe.ts';

const TOKEN = 'b'.repeat(43);
const unlock = {
  sessionToken: 'jwt',
  expiresAt: new Date(Date.now() + 86_400_000).toISOString(),
  linkType: 'CLIENT',
  scopes: ['consent:accept', 'sheet:view'],
  client: { firstName: 'Bia', modality: 'CONSULTORIA' },
  consentRequired: true,
  trainerName: 'Ana',
};
const sheetResponse = {
  sheet: null,
  nextWorkoutId: null,
  openSession: null,
  recentSessions: [],
  entitlements: { POSTURE_ASSESSMENT: false, SKINFOLD_ASSESSMENT: false },
};

let post: ReturnType<typeof vi.fn>;
let get: ReturnType<typeof vi.fn>;
let container: Container;

beforeEach(() => {
  localStorage.clear();
  document.querySelectorAll('link[rel="manifest"]').forEach((el) => el.remove());
  post = vi.fn();
  get = vi.fn();
  const http = { post, get } as unknown as HttpClient;
  const telemetry = noopTelemetry();
  const ports = { http: () => http, telemetry: () => telemetry };
  container = {
    surface: 'client',
    http,
    telemetry,
    queryClient: new QueryClient({ defaultOptions: { queries: { retry: false } } }),
    linkSessionStore: createLinkSessionStore(ports, {
      storage: localStorage,
      now: () => Date.now(),
    }),
    syncStore: createSyncStore(),
    uiStore: createUiStore(undefined),
    anamnesisDraftStore: createAnamnesisDraftStore(),
    workoutSessionStore: createWorkoutSessionStore(),
  } as unknown as Container;
  setContainer(container);
});

function renderFlow(token: string | null) {
  return render(
    <QueryClientProvider client={container.queryClient}>
      <ClientFlow container={container} token={token} />
    </QueryClientProvider>,
  );
}

async function typePin(pin: string) {
  const boxes = await screen.findAllByLabelText(/Dígito \d de 6/);
  await userEvent.click(boxes[0]!);
  await userEvent.keyboard(pin);
}

describe('ClientFlow', () => {
  it('shows an invalid-link message without a token', () => {
    renderFlow(null);
    expect(screen.getByRole('heading', { name: /Este link não é válido/ })).toBeInTheDocument();
  });

  it('asks the PIN, then the consent, then shows the shell with the empty state', async () => {
    post.mockResolvedValueOnce(unlock).mockResolvedValueOnce(undefined);
    get.mockResolvedValue(sheetResponse);
    const { container: el } = renderFlow(TOKEN);
    expect(screen.getByRole('heading', { name: 'Olá! Digite seu PIN' })).toBeInTheDocument();
    await expectNoA11yViolations(el);
    await typePin('123456');
    expect(await screen.findByRole('heading', { name: 'Antes de começar' })).toBeInTheDocument();
    expect(document.querySelector('link[rel="manifest"]')).toHaveAttribute(
      'href',
      expect.stringContaining('/v1/link/manifest.webmanifest'),
    );
    await userEvent.click(screen.getByLabelText('Li e aceito os termos de uso.'));
    await userEvent.click(screen.getByLabelText(/Autorizo o tratamento/));
    await userEvent.click(screen.getByRole('button', { name: 'Aceitar e continuar' }));
    expect(await screen.findByRole('heading', { name: 'Nenhuma ficha ativa' })).toBeInTheDocument();
    expect(screen.getByText('Olá, Bia!')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Treino' })).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'Avaliações' })).not.toBeInTheDocument();
    // R-W16: the "Sobre" link opens a new window, and its name says so.
    expect(screen.getByRole('link', { name: 'Sobre (abre em nova janela)' })).toHaveAttribute(
      'target',
      '_blank',
    );
  });

  it('shows the Avaliações tab only when an entitlement is on', async () => {
    container.linkSessionStore.getState().selectToken(TOKEN);
    container.linkSessionStore.getState().setSession(TOKEN, {
      ...unlock,
      expiresAt: Date.now() + 1000,
      consentRequired: false,
    } as never);
    get.mockResolvedValue({
      ...sheetResponse,
      entitlements: { POSTURE_ASSESSMENT: true, SKINFOLD_ASSESSMENT: false },
    });
    renderFlow(TOKEN);
    expect(await screen.findByRole('link', { name: 'Avaliações' })).toBeInTheDocument();
  });

  it('switches the tabs without a router and keeps the page URL', async () => {
    container.linkSessionStore.getState().selectToken(TOKEN);
    container.linkSessionStore.getState().setSession(TOKEN, {
      ...unlock,
      expiresAt: Date.now() + 1000,
      consentRequired: false,
    } as never);
    const activeSheet = {
      id: '99999999-9999-4999-8999-999999999999',
      name: 'Hipertrofia',
      goal: null,
      workouts: [],
      exercises: [],
    };
    get.mockImplementation(async (path: string) =>
      path.startsWith('/v1/link/history')
        ? { items: [], nextCursor: null }
        : { ...sheetResponse, sheet: activeSheet },
    );
    renderFlow(TOKEN);
    const before = window.location.href;
    await userEvent.click(await screen.findByRole('link', { name: 'Histórico' }));
    expect(await screen.findByText('Nenhum treino registrado')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Histórico' })).toHaveAttribute('aria-current', 'page');
    expect(window.location.href).toBe(before);
    await userEvent.click(screen.getByRole('link', { name: 'Treino' }));
    expect(screen.getByRole('link', { name: 'Treino' })).toHaveAttribute('aria-current', 'page');
  });

  it('shows the lock message with the remaining time on PIN_LOCKED', async () => {
    post.mockRejectedValue(
      new HttpError({
        type: 'about:blank',
        title: 'x',
        status: 423,
        code: 'PIN_LOCKED',
        retryAfterSeconds: 300,
      } as never),
    );
    renderFlow(TOKEN);
    await typePin('000000');
    expect(
      await screen.findByRole('heading', { name: 'Acesso bloqueado por enquanto' }),
    ).toBeInTheDocument();
    expect(screen.getByRole('status')).toHaveTextContent(/Tente novamente em (5 min|4 min 59 s)/);
  });

  it('shows the remaining attempts on PIN_INVALID', async () => {
    post.mockRejectedValue(
      new HttpError({
        type: 'about:blank',
        title: 'x',
        status: 401,
        code: 'PIN_INVALID',
        remainingAttempts: 2,
      } as never),
    );
    renderFlow(TOKEN);
    await typePin('000000');
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'PIN incorreto. Tentativas restantes: 2.',
    );
  });

  it('opens the anamnesis shell for an ANAMNESIS link', async () => {
    get.mockResolvedValue({
      id: '6f1c2e3a-5b7d-4c8e-9f0a-1b2c3d4e5f70',
      status: 'EXPIRED',
      templateVersion: 1,
      modality: 'CONSULTORIA',
      expiresAt: new Date().toISOString(),
      submittedAt: null,
      schema: {
        sections: [
          {
            id: 's',
            title: 'S',
            questions: [{ id: 'q', label: 'Q', type: 'TEXT', required: false, medicalFlag: false }],
          },
        ],
      },
      answers: null,
    });
    container.linkSessionStore.getState().selectToken(TOKEN);
    container.linkSessionStore.getState().setSession(TOKEN, {
      ...unlock,
      linkType: 'ANAMNESIS',
      expiresAt: Date.now() + 1000,
      consentRequired: false,
    } as never);
    renderFlow(TOKEN);
    expect(await screen.findByRole('heading', { name: 'Anamnese' })).toBeInTheDocument();
    expect(await screen.findByRole('heading', { name: 'Este pedido expirou' })).toBeInTheDocument();
  });
});
