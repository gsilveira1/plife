import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { LinkSheetResponse } from '@personallife/contracts';
import { createSyncStore } from '../../stores/syncStore.ts';
import { createUiStore } from '../../stores/uiStore.ts';
import { createWorkoutSessionStore } from '../../stores/workoutSessionStore.ts';
import type { HttpClient } from '../../services/http.ts';
import { noopTelemetry } from '../../services/telemetry.ts';
import { setContainer, type Container } from '../../services/container.ts';
import { expectNoA11yViolations } from '../../test/axe.ts';
import { repdbPair } from '../exercise-media/fixtures.ts';
import { WorkoutTab } from './WorkoutTab.tsx';
import { parseLoadPrescription, parseRepsPrescription } from './SessionScreen.tsx';

const TOKEN = 'c'.repeat(43);
const EX1 = '11111111-1111-4111-8111-111111111111';
const EX2 = '22222222-2222-4222-8222-222222222222';
const W_A = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const W_B = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';

const sheet: LinkSheetResponse['sheet'] = {
  id: '99999999-9999-4999-8999-999999999999',
  clientId: '33333333-3333-4333-8333-333333333333',
  trainerId: '44444444-4444-4444-8444-444444444444',
  name: 'Hipertrofia',
  goal: 'Ganho de massa',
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
          reps: '8-12',
          load: '20kg',
          restSeconds: 45,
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
          sets: 3,
          reps: '10',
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
      equipment: 'BARBELL',
      primaryMuscles: ['CHEST'],
      instructions: ['Deite no banco.'],
      mediaUrl: null,
      media: [],
    },
    {
      id: EX2,
      name: 'Agachamento',
      equipment: null,
      primaryMuscles: ['QUADRICEPS'],
      instructions: [],
      mediaUrl: null,
      media: [],
    },
  ],
};

let container: Container;
let get: ReturnType<typeof vi.fn>;
let request: ReturnType<typeof vi.fn>;

function response(overrides: Partial<LinkSheetResponse> = {}): LinkSheetResponse {
  return {
    sheet,
    nextWorkoutId: W_B,
    openSession: null,
    recentSessions: [],
    entitlements: { POSTURE_ASSESSMENT: false, SKINFOLD_ASSESSMENT: false },
    ...overrides,
  };
}

beforeEach(() => {
  get = vi.fn();
  request = vi.fn(async () => ({}));
  const http = { get, request } as unknown as HttpClient;
  const syncStore = createSyncStore();
  // The outbox entries belong to the link session of this page (finding A2).
  syncStore.getState().bindOutbox({
    owner: () => TOKEN,
    httpFor: () => http,
    telemetry: noopTelemetry(),
  });
  container = {
    surface: 'client',
    http,
    telemetry: noopTelemetry(),
    queryClient: new QueryClient({ defaultOptions: { queries: { retry: false } } }),
    syncStore,
    uiStore: createUiStore(undefined),
    workoutSessionStore: createWorkoutSessionStore(),
  } as unknown as Container;
  // The container binds the link session of this page to the workout store (follow-up 7).
  container.workoutSessionStore.getState().bindOwner(TOKEN);
  setContainer(container);
});

function renderTab() {
  return render(
    <QueryClientProvider client={container.queryClient}>
      <WorkoutTab container={container} token={TOKEN} />
    </QueryClientProvider>,
  );
}

describe('prescription parsing', () => {
  it('reads the first number of the reps and the load texts', () => {
    expect(parseRepsPrescription('8-12')).toBe(8);
    expect(parseRepsPrescription('até a falha')).toBeNull();
    expect(parseLoadPrescription('20kg')).toBe(20);
    expect(parseLoadPrescription('12,5 kg')).toBe(12.5);
    expect(parseLoadPrescription(null)).toBeNull();
  });
});

describe('WorkoutTab', () => {
  it('highlights the workout of the day (RN21) and lets the client pick another one', async () => {
    get.mockResolvedValue(response());
    const { container: el } = renderTab();
    expect(await screen.findByRole('heading', { name: 'Hipertrofia' })).toBeInTheDocument();
    const radioB = screen.getByRole('radio', { name: /Treino B/ });
    expect(radioB).toBeChecked();
    expect(within(radioB.closest('label')!).getByText('Treino da vez')).toBeInTheDocument();
    expect(screen.getByRole('radio', { name: /Treino A/ })).not.toBeChecked();
    await expectNoA11yViolations(el);
    await userEvent.click(screen.getByRole('radio', { name: /Treino A/ }));
    expect(screen.getByRole('radio', { name: /Treino A/ })).toBeChecked();
    expect(container.workoutSessionStore.getState().selectedWorkoutId).toBe(W_A);
  });

  it('starts the chosen workout locally, marks a set, starts the rest timer, and finishes with the effort', async () => {
    get.mockResolvedValue(response({ nextWorkoutId: W_A }));
    const { container: el } = renderTab();
    await userEvent.click(await screen.findByRole('button', { name: 'Iniciar treino' }));
    expect(
      await screen.findByRole('heading', { name: 'Treino em andamento: Treino A' }),
    ).toBeInTheDocument();
    const state = container.workoutSessionStore.getState();
    expect(state.sessionId).toMatch(/^[0-9a-f-]{36}$/);
    expect(state.sheetId).toBe(sheet.id);
    expect(state.workoutId).toBe(W_A);
    expect(screen.getByRole('progressbar')).toHaveAttribute('aria-valuenow', '0');
    expect(screen.getByRole('heading', { name: 'Supino reto' })).toBeInTheDocument();
    await expectNoA11yViolations(el);

    await userEvent.click(screen.getByRole('button', { name: 'Marcar série 1 como feita' }));
    expect(await screen.findByLabelText('Série 1 concluída')).toHaveTextContent('8 rep. x 20 kg');
    expect(screen.getByRole('progressbar')).toHaveAttribute('aria-valuenow', '1');
    expect(await screen.findByRole('timer')).toHaveTextContent('0:45');
    expect(container.workoutSessionStore.getState().sets).toHaveLength(1);
    // The marked button unmounts: the focus moves to the next pending set, which describes its values.
    const next = screen.getByRole('button', { name: 'Marcar série 2 como feita' });
    expect(next).toHaveFocus();
    expect(next).toHaveAccessibleDescription('8 rep. x 20 kg');

    // The second set is edited with the steppers before it is marked.
    await userEvent.click(screen.getByRole('button', { name: 'Editar série 2' }));
    expect(screen.getByLabelText('Repetições')).toHaveFocus();
    await userEvent.click(screen.getByRole('button', { name: 'Aumentar Repetições' }));
    await userEvent.click(screen.getByRole('button', { name: 'Aumentar Carga (kg)' }));
    await userEvent.click(screen.getByRole('button', { name: 'Concluir série' }));
    expect(await screen.findByLabelText('Série 2 concluída')).toHaveTextContent('9 rep. x 22.5 kg');
    expect(screen.getByRole('progressbar')).toHaveAttribute('aria-valuenow', '2');

    await userEvent.click(screen.getByRole('button', { name: 'Concluir treino' }));
    // Radio group pattern: one tab stop, the arrow keys move and select (X14).
    const first = await screen.findByRole('radio', { name: 'Esforço 1' });
    expect(first).toHaveAttribute('tabindex', '0');
    expect(screen.getByRole('radio', { name: 'Esforço 2' })).toHaveAttribute('tabindex', '-1');
    await userEvent.click(screen.getByRole('radio', { name: 'Esforço 7' }));
    await userEvent.keyboard('{ArrowRight}');
    expect(screen.getByRole('radio', { name: 'Esforço 8' })).toHaveAttribute(
      'aria-checked',
      'true',
    );
    expect(screen.getByRole('radio', { name: 'Esforço 8' })).toHaveFocus();
    await userEvent.keyboard('{ArrowLeft}');
    expect(screen.getByRole('radio', { name: 'Esforço 7' })).toHaveAttribute(
      'aria-checked',
      'true',
    );
    expect(screen.getByRole('radio', { name: 'Esforço 7' })).toHaveAttribute('tabindex', '0');
    await userEvent.click(screen.getByRole('button', { name: 'Concluir' }));
    await vi.waitFor(() => expect(container.workoutSessionStore.getState().sessionId).toBeNull());
    await vi.waitFor(() =>
      expect(container.uiStore.getState().toasts.map((t) => t.message)).toContain(
        'Treino concluído! Bom descanso.',
      ),
    );
    expect(await screen.findByRole('button', { name: 'Iniciar treino' })).toBeInTheDocument();
  });

  it('resumes a persisted session of the same sheet on reopen (RN22)', async () => {
    container.workoutSessionStore.getState().start({
      sessionId: '55555555-5555-4555-8555-555555555555',
      sheetId: sheet.id,
      workoutId: W_B,
      mode: 'SELF_GUIDED',
      sets: [
        {
          id: 's1',
          sheetExerciseId: 'row-2',
          exerciseId: EX2,
          setNumber: 1,
          reps: 10,
          load: null,
          loggedAt: 1,
        },
      ],
    });
    get.mockResolvedValue(response());
    renderTab();
    expect(
      await screen.findByRole('heading', { name: 'Treino em andamento: Treino B' }),
    ).toBeInTheDocument();
    expect(screen.getByLabelText('Série 1 concluída')).toHaveTextContent('10 rep.');
    expect(screen.getByRole('progressbar')).toHaveAttribute('aria-valuetext', '1 de 3 séries');
  });

  it('offers to continue the open session that the server reports', async () => {
    const open = {
      id: '66666666-6666-4666-8666-666666666666',
      workoutId: W_A,
      workoutName: 'Treino A',
      startedAt: '2026-10-17T10:00:00.000Z',
      finishedAt: null,
      setCount: 1,
    };
    get.mockImplementation(async (path: string) =>
      path.startsWith('/v1/link/history')
        ? {
            items: [
              {
                id: open.id,
                clientId: sheet.clientId,
                sheetId: sheet.id,
                workoutId: W_A,
                workoutName: 'Treino A',
                startedAt: open.startedAt,
                finishedAt: null,
                perceivedEffort: null,
                recordedBy: 'CLIENT_LINK',
                mode: 'SELF_GUIDED',
                sets: [
                  {
                    id: '77777777-7777-4777-8777-777777777777',
                    sessionId: open.id,
                    exerciseId: EX1,
                    setNumber: 1,
                    reps: 8,
                    loadKg: 20,
                    done: true,
                    loggedAt: open.startedAt,
                  },
                ],
              },
            ],
            nextCursor: null,
          }
        : response({ openSession: open }),
    );
    renderTab();
    await userEvent.click(await screen.findByRole('button', { name: 'Continuar treino' }));
    expect(
      await screen.findByRole('heading', { name: 'Treino em andamento: Treino A' }),
    ).toBeInTheDocument();
    expect(container.workoutSessionStore.getState().sessionId).toBe(open.id);
    expect(screen.getByLabelText('Série 1 concluída')).toHaveTextContent('8 rep. x 20 kg');
  });

  it('shows the thumbnail left of the exercise name and opens "Como fazer" without blocking the session', async () => {
    const withMedia = {
      ...sheet!,
      workouts: sheet!.workouts.map((w) =>
        w.id === W_A ? { ...w, items: [{ ...w.items[0]!, notes: 'Desça devagar.' }] } : w,
      ),
      exercises: sheet!.exercises.map((e) => (e.id === EX1 ? { ...e, media: repdbPair('s') } : e)),
    };
    get.mockResolvedValue(response({ sheet: withMedia, nextWorkoutId: W_A }));
    const { container: el } = renderTab();
    await userEvent.click(await screen.findByRole('button', { name: 'Iniciar treino' }));
    const card = (await screen.findByRole('heading', { name: 'Supino reto' })).closest('li')!;
    const thumbButton = within(card).getByRole('button', { name: 'Ver mídia de Supino reto' });
    expect(within(thumbButton).getByRole('img')).toHaveAttribute(
      'alt',
      'Supino reto, Posição inicial',
    );
    await expectNoA11yViolations(el);

    await userEvent.click(thumbButton);
    const sheetDialog = screen.getByRole('dialog', { name: 'Como fazer: Supino reto' });
    expect(within(sheetDialog).getByText('Desça devagar.')).toBeInTheDocument();
    expect(within(sheetDialog).getByRole('link', { name: /RepDB/ })).toBeInTheDocument();

    // The sheet stays open while the client marks a set; the rest timer shows.
    await userEvent.click(screen.getByRole('button', { name: 'Marcar série 1 como feita' }));
    expect(await screen.findByRole('timer')).toBeInTheDocument();
    expect(screen.getByRole('dialog', { name: 'Como fazer: Supino reto' })).toBeInTheDocument();
    expect(screen.getByLabelText('Série 1 concluída')).toBeInTheDocument();

    await userEvent.click(within(sheetDialog).getByRole('button', { name: 'Fechar janela' }));
    expect(screen.queryByRole('dialog')).toBeNull();
    await userEvent.click(within(card).getByRole('button', { name: 'Como fazer: Supino reto' }));
    expect(screen.getByRole('dialog', { name: 'Como fazer: Supino reto' })).toBeInTheDocument();
  });

  it('shows the muscle-group icon and no "Como fazer" control for an exercise without media and steps', async () => {
    get.mockResolvedValue(response({ nextWorkoutId: W_B }));
    renderTab();
    await userEvent.click(await screen.findByRole('button', { name: 'Iniciar treino' }));
    const card = (await screen.findByRole('heading', { name: 'Agachamento' })).closest('li')!;
    expect(card.querySelector('[data-media-thumb="fallback"]')).not.toBeNull();
    expect(within(card).queryByRole('button', { name: /Como fazer/ })).toBeNull();
  });
});
