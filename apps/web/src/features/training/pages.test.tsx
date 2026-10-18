import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import {
  createMemoryHistory,
  createRootRoute,
  createRouter,
  Outlet,
  RouterProvider,
} from '@tanstack/react-router';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type {
  AuthUser,
  SheetWithExercises,
  TrainerDashboard,
  TrainingSession,
} from '@personallife/contracts';
import { setContainer, type Container } from '../../services/container.ts';
import { HttpError, type HttpClient } from '../../services/http.ts';
import { noopTelemetry } from '../../services/telemetry.ts';
import { createAuthStore } from '../../stores/authStore.ts';
import { createSyncStore } from '../../stores/syncStore.ts';
import { createUiStore } from '../../stores/uiStore.ts';
import { expectNoA11yViolations } from '../../test/axe.ts';
import { trainingRoutes } from './routes.tsx';

const CLIENT_ID = '6f1c2e3a-5b7d-4c8e-9f0a-1b2c3d4e5f61';
const EX1 = '11111111-1111-4111-8111-111111111111';
const EX2 = '22222222-2222-4222-8222-222222222222';
const W_A = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const W_B = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
const SHEET_ID = '99999999-9999-4999-8999-999999999999';

const user: AuthUser = {
  id: '6f1c2e3a-5b7d-4c8e-9f0a-1b2c3d4e5f60',
  email: 'ana@example.com',
  name: 'Ana',
  mfaEnabled: false,
  memberships: [],
  permissions: ['training-log:read', 'training-log:write'],
  tenantId: CLIENT_ID,
};

const sheet: SheetWithExercises = {
  id: SHEET_ID,
  clientId: CLIENT_ID,
  trainerId: user.id,
  name: 'Hipertrofia',
  goal: null,
  status: 'ACTIVE',
  activatedAt: '2026-10-01T00:00:00.000Z',
  archivedAt: null,
  validUntil: null,
  copiedFromId: null,
  version: 1,
  createdAt: '2026-10-01T00:00:00.000Z',
  updatedAt: '2026-10-01T00:00:00.000Z',
  workouts: [
    {
      id: W_A,
      name: 'Treino A',
      order: 0,
      items: [
        {
          id: 'row-1',
          exerciseId: EX1,
          order: 0,
          sets: 2,
          reps: '10',
          load: '20kg',
          restSeconds: 60,
          notes: null,
        },
      ],
    },
    {
      id: W_B,
      name: 'Treino B',
      order: 1,
      items: [
        {
          id: 'row-2',
          exerciseId: EX2,
          order: 0,
          sets: 1,
          reps: '12',
          load: null,
          restSeconds: null,
          notes: null,
        },
      ],
    },
  ],
  exercises: [
    {
      id: EX1,
      name: 'Supino reto',
      equipment: null,
      primaryMuscles: [],
      instructions: [],
      mediaUrl: null,
      media: [],
    },
    {
      id: EX2,
      name: 'Agachamento',
      equipment: null,
      primaryMuscles: [],
      instructions: [],
      mediaUrl: null,
      media: [],
    },
  ],
};

const summary = { ...sheet, workouts: undefined, exercises: undefined, workoutCount: 2 };

const session: TrainingSession = {
  id: '77777777-7777-4777-8777-777777777777',
  clientId: CLIENT_ID,
  sheetId: SHEET_ID,
  workoutId: W_A,
  workoutName: 'Treino A',
  startedAt: '2026-10-15T10:00:00.000Z',
  finishedAt: '2026-10-15T11:00:00.000Z',
  perceivedEffort: 8,
  recordedBy: 'TRAINER',
  mode: 'IN_PERSON',
  sets: [
    {
      id: '88888888-8888-4888-8888-888888888888',
      sessionId: '77777777-7777-4777-8777-777777777777',
      exerciseId: EX1,
      setNumber: 1,
      reps: 10,
      loadKg: 20,
      done: true,
      loggedAt: '2026-10-15T10:10:00.000Z',
    },
  ],
};

const dashboard: TrainerDashboard = {
  activeClients: 12,
  inactiveClients: 3,
  planLimit: 30,
  sessionsLast7Days: 21,
  pendingAnamneses: 2,
  clientsWithoutActiveSheet: 1,
  clientsInactiveFor14Days: [
    { clientId: CLIENT_ID, name: 'Bruno', lastSessionAt: null },
    {
      clientId: '6f1c2e3a-5b7d-4c8e-9f0a-1b2c3d4e5f62',
      name: 'Carla',
      lastSessionAt: '2026-09-20T10:00:00.000Z',
    },
  ],
};

let get: ReturnType<typeof vi.fn>;
let post: ReturnType<typeof vi.fn>;
let container: Container;

/** Answers the GET calls of the pages by path. */
function routeGets(overrides: Record<string, unknown> = {}) {
  get.mockImplementation(async (path: string) => {
    for (const [prefix, value] of Object.entries(overrides)) {
      if (path.startsWith(prefix)) {
        if (value instanceof Error) throw value;
        return value;
      }
    }
    if (path === '/v1/dashboard') return dashboard;
    if (path.startsWith(`/v1/clients/${CLIENT_ID}/sheets`))
      return { items: [summary], nextCursor: null };
    if (path === `/v1/sheets/${SHEET_ID}/full`) return sheet;
    if (path.startsWith(`/v1/clients/${CLIENT_ID}/sessions`))
      return { items: [session], nextCursor: null };
    if (path.startsWith(`/v1/clients/${CLIENT_ID}/progress`))
      return {
        exerciseId: EX1,
        points: [
          {
            sessionId: session.id,
            date: session.startedAt,
            maxLoadKg: 20,
            totalVolumeKg: 400,
            totalReps: 20,
            sets: 2,
          },
          {
            sessionId: '77777777-7777-4777-8777-777777777778',
            date: '2026-10-16T10:00:00.000Z',
            maxLoadKg: 22.5,
            totalVolumeKg: 450,
            totalReps: 20,
            sets: 2,
          },
        ],
      };
    throw new Error(`unexpected GET ${path}`);
  });
}

beforeEach(() => {
  get = vi.fn();
  post = vi.fn();
  const http = { get, post } as unknown as HttpClient;
  const telemetry = { ...noopTelemetry(), trackError: vi.fn(() => 'ref'), trackEvent: vi.fn() };
  container = {
    surface: 'trainer',
    http,
    telemetry,
    queryClient: new QueryClient({ defaultOptions: { queries: { retry: false } } }),
    authStore: createAuthStore({ http: () => http, telemetry: () => telemetry }),
    syncStore: createSyncStore(),
    uiStore: createUiStore(undefined),
  } as unknown as Container;
  container.authStore.getState().setSession('tok', 900, user);
  setContainer(container);
});

function renderAt(path: string) {
  const rootRoute = createRootRoute({ component: () => <Outlet /> });
  const routeTree = rootRoute.addChildren(trainingRoutes(() => rootRoute, container));
  const router = createRouter({
    routeTree,
    history: createMemoryHistory({ initialEntries: [path] }),
  });
  const result = render(
    <QueryClientProvider client={container.queryClient}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  );
  return { ...result, router };
}

describe('DashboardPage', () => {
  it('shows the counts, the plan limit, and the inactive clients', async () => {
    routeGets();
    const { container: el } = renderAt('/dashboard');
    expect(await screen.findByText('12 de 30')).toBeInTheDocument();
    expect(screen.getByText('21')).toBeInTheDocument();
    expect(screen.getByText('Nunca treinou')).toBeInTheDocument();
    expect(screen.getByText(/Último treino em 20\/09\/2026/)).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Ver histórico: Bruno' })).toHaveAttribute(
      'href',
      `/clients/${CLIENT_ID}/sessions`,
    );
    expect(screen.getByRole('link', { name: 'Ver clientes' })).toHaveAttribute('href', '/clients');
    await expectNoA11yViolations(el);
  });

  it('shows the error, reports a network fault, and retries', async () => {
    routeGets({ '/v1/dashboard': new Error('offline') });
    renderAt('/dashboard');
    expect(
      await screen.findByText('Sem conexão com o servidor. Verifique sua internet.'),
    ).toBeInTheDocument();
    expect(container.telemetry.trackError).toHaveBeenCalledWith(expect.any(Error), {
      component: 'DashboardPage',
    });
    routeGets();
    await userEvent.click(screen.getByRole('button', { name: 'Tentar novamente' }));
    expect(await screen.findByText('12 de 30')).toBeInTheDocument();
  });

  it('does not report a 403 answer as a fault', async () => {
    routeGets({
      '/v1/dashboard': new HttpError({
        type: 'about:blank',
        title: 'Forbidden',
        status: 403,
        code: 'FORBIDDEN',
      }),
    });
    renderAt('/dashboard');
    expect(await screen.findByText('Você não tem permissão para esta ação.')).toBeInTheDocument();
    expect(container.telemetry.trackError).not.toHaveBeenCalled();
  });
});

describe('ClientSessionsPage', () => {
  it('lists the sessions with the exercise names and sends the filters', async () => {
    routeGets();
    const { container: el } = renderAt(`/clients/${CLIENT_ID}/sessions`);
    expect(await screen.findByText('Treino A')).toBeInTheDocument();
    expect(screen.getByText(/Registrado pelo personal/)).toBeInTheDocument();
    await userEvent.click(screen.getByText('Ver séries'));
    expect(await screen.findByText('Supino reto')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Registrar sessão presencial' })).toHaveAttribute(
      'href',
      `/clients/${CLIENT_ID}/sessions/new`,
    );
    await expectNoA11yViolations(el);

    await userEvent.selectOptions(screen.getByLabelText('Ficha'), 'active');
    await waitFor(() =>
      expect(get).toHaveBeenCalledWith(
        expect.stringContaining(`sheetId=${SHEET_ID}`),
        expect.anything(),
      ),
    );
    await userEvent.type(screen.getByLabelText('De'), '2026-10-01');
    await waitFor(() =>
      expect(get).toHaveBeenCalledWith(
        expect.stringContaining(
          `from=${encodeURIComponent(new Date('2026-10-01T00:00:00.000').toISOString())}`,
        ),
        expect.anything(),
      ),
    );
  });

  it('shows the empty state', async () => {
    routeGets({ [`/v1/clients/${CLIENT_ID}/sessions`]: { items: [], nextCursor: null } });
    renderAt(`/clients/${CLIENT_ID}/sessions`);
    expect(await screen.findByText('Nenhum treino neste período.')).toBeInTheDocument();
  });
});

describe('RecordSessionPage', () => {
  it('records an in-person session with the sets and the Idempotency-Key, then opens the list', async () => {
    routeGets();
    post.mockResolvedValue(session);
    const { container: el, router } = renderAt(`/clients/${CLIENT_ID}/sessions/new`);
    expect(await screen.findByRole('radio', { name: 'Treino A' })).toBeChecked();
    expect(screen.getByRole('radio', { name: 'Presencial' })).toBeChecked();
    expect(screen.getAllByLabelText(/Rep\. série/)).toHaveLength(2);
    await expectNoA11yViolations(el);

    await userEvent.click(screen.getByRole('radio', { name: 'Treino B' }));
    expect(screen.getAllByLabelText(/Rep\. série/)).toHaveLength(1);
    await userEvent.click(screen.getByRole('radio', { name: 'Treino A' }));
    await userEvent.clear(screen.getByLabelText('Carga série 2 (kg)'));
    await userEvent.type(screen.getByLabelText('Carga série 2 (kg)'), '22.5');
    await userEvent.selectOptions(screen.getByLabelText('Esforço percebido (1 a 10)'), '8');
    await userEvent.click(screen.getByRole('button', { name: 'Salvar sessão' }));

    await waitFor(() => expect(post).toHaveBeenCalledTimes(1));
    const [path, body, options] = post.mock.calls[0]!;
    expect(path).toBe(`/v1/clients/${CLIENT_ID}/sessions`);
    expect(options.idempotencyKey).toBe(body.id);
    expect(body).toMatchObject({
      sheetId: SHEET_ID,
      workoutId: W_A,
      mode: 'IN_PERSON',
      perceivedEffort: 8,
      sets: [
        { exerciseId: EX1, setNumber: 1, reps: 10, loadKg: 20 },
        { exerciseId: EX1, setNumber: 2, reps: 10, loadKg: 22.5 },
      ],
    });
    await waitFor(() =>
      expect(router.state.location.pathname).toBe(`/clients/${CLIENT_ID}/sessions`),
    );
    expect(container.uiStore.getState().toasts.at(-1)?.message).toBe('Sessão registrada.');
  });

  it('shows the RN25 error of the API and keeps the same key on a retry', async () => {
    routeGets();
    post.mockRejectedValueOnce(
      new HttpError({
        type: 'about:blank',
        title: 'Conflict',
        status: 409,
        code: 'MODALITY_MODE_MISMATCH',
      }),
    );
    post.mockResolvedValueOnce(session);
    renderAt(`/clients/${CLIENT_ID}/sessions/new`);
    await screen.findByRole('radio', { name: 'Treino A' });
    await userEvent.click(screen.getByRole('button', { name: 'Salvar sessão' }));
    await waitFor(() =>
      expect(container.uiStore.getState().toasts.at(-1)?.message).toBe(
        'Este tipo de registro não vale para a modalidade do cliente.',
      ),
    );
    expect(container.telemetry.trackError).not.toHaveBeenCalled();
    await userEvent.click(screen.getByRole('button', { name: 'Salvar sessão' }));
    await waitFor(() => expect(post).toHaveBeenCalledTimes(2));
    expect(post.mock.calls[1]![2].idempotencyKey).toBe(post.mock.calls[0]![2].idempotencyKey);
  });

  it('shows the field errors and does not send an empty session', async () => {
    routeGets();
    renderAt(`/clients/${CLIENT_ID}/sessions/new`);
    await screen.findByRole('radio', { name: 'Treino B' });
    await userEvent.click(screen.getByRole('radio', { name: 'Treino B' }));
    await userEvent.click(screen.getByRole('checkbox', { name: 'Série 1 feita' }));
    await userEvent.clear(screen.getByLabelText(/Duração/));
    await userEvent.click(screen.getByRole('button', { name: 'Salvar sessão' }));
    expect(await screen.findByText('Informe uma duração de 1 a 600 minutos.')).toBeInTheDocument();
    expect(post).not.toHaveBeenCalled();
    await userEvent.type(screen.getByLabelText(/Duração/), '45');
    await userEvent.click(screen.getByRole('button', { name: 'Salvar sessão' }));
    expect(await screen.findByText('Marque pelo menos uma série feita.')).toBeInTheDocument();
    expect(post).not.toHaveBeenCalled();
  });

  it('tells the trainer when the client has no active sheet', async () => {
    routeGets({ [`/v1/clients/${CLIENT_ID}/sheets`]: { items: [], nextCursor: null } });
    renderAt(`/clients/${CLIENT_ID}/sessions/new`);
    expect(
      await screen.findByText(
        'O cliente não tem ficha ativa. Ative uma ficha para registrar sessões.',
      ),
    ).toBeInTheDocument();
  });
});

describe('ProgressPage', () => {
  it('shows the chart and the table of one exercise', async () => {
    routeGets();
    const { container: el } = renderAt(`/clients/${CLIENT_ID}/progress`);
    await userEvent.selectOptions(await screen.findByLabelText('Exercício'), EX1);
    expect(await screen.findByRole('img', { name: /Carga máxima/ })).toBeInTheDocument();
    const table = screen.getByRole('table', { name: 'Tabela dos pontos do gráfico' });
    expect(within(table).getAllByRole('row')).toHaveLength(3);
    expect(within(table).getByText('22.5')).toBeInTheDocument();
    expect(get).toHaveBeenCalledWith(
      `/v1/clients/${CLIENT_ID}/progress?exerciseId=${EX1}`,
      expect.anything(),
    );
    await expectNoA11yViolations(el);
  });
});

describe('route guards', () => {
  it('redirects a trainer without training-log:write away from the form', async () => {
    container.authStore
      .getState()
      .setSession('tok', 900, { ...user, permissions: ['training-log:read'] });
    routeGets();
    const { router } = renderAt(`/clients/${CLIENT_ID}/sessions/new`);
    await waitFor(() => expect(router.state.location.pathname).toBe('/'));
    expect(container.uiStore.getState().toasts.at(-1)?.message).toBe(
      'Sua conta não tem acesso a esta área.',
    );
  });
});
