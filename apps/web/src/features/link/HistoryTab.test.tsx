import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { SessionPage } from '@personallife/contracts';
import { createSyncStore } from '../../stores/syncStore.ts';
import { createUiStore } from '../../stores/uiStore.ts';
import { createWorkoutSessionStore } from '../../stores/workoutSessionStore.ts';
import type { HttpClient } from '../../services/http.ts';
import { noopTelemetry } from '../../services/telemetry.ts';
import { setContainer, type Container } from '../../services/container.ts';
import { expectNoA11yViolations } from '../../test/axe.ts';
import { HistoryTab } from './HistoryTab.tsx';

const TOKEN = 'd'.repeat(43);
const EX1 = '11111111-1111-4111-8111-111111111111';

function session(id: string, startedAt: string, finished: boolean): SessionPage['items'][number] {
  return {
    id,
    clientId: '33333333-3333-4333-8333-333333333333',
    sheetId: '99999999-9999-4999-8999-999999999999',
    workoutId: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
    workoutName: 'Treino A',
    startedAt,
    finishedAt: finished ? startedAt : null,
    perceivedEffort: finished ? 8 : null,
    recordedBy: 'CLIENT_LINK',
    mode: 'SELF_GUIDED',
    sets: [
      {
        id: `${id}-1`,
        sessionId: id,
        exerciseId: EX1,
        setNumber: 2,
        reps: 8,
        loadKg: 22.5,
        done: true,
        loggedAt: startedAt,
      },
      {
        id: `${id}-2`,
        sessionId: id,
        exerciseId: EX1,
        setNumber: 1,
        reps: 10,
        loadKg: 20,
        done: true,
        loggedAt: startedAt,
      },
    ],
  };
}

let container: Container;
let get: ReturnType<typeof vi.fn>;

beforeEach(() => {
  get = vi.fn();
  const http = { get } as unknown as HttpClient;
  container = {
    surface: 'client',
    http,
    telemetry: noopTelemetry(),
    queryClient: new QueryClient({ defaultOptions: { queries: { retry: false } } }),
    syncStore: createSyncStore(),
    uiStore: createUiStore(undefined),
    workoutSessionStore: createWorkoutSessionStore(),
  } as unknown as Container;
  setContainer(container);
});

function renderTab() {
  return render(
    <QueryClientProvider client={container.queryClient}>
      <HistoryTab container={container} token={TOKEN} />
    </QueryClientProvider>,
  );
}

describe('HistoryTab', () => {
  it('lists the sessions with date, workout, sets, and effort; the details show the sets in order', async () => {
    get.mockImplementation(async (path: string) => {
      if (path.startsWith('/v1/link/history')) {
        return path.includes('cursor=')
          ? { items: [session('s2', '2026-10-10T10:00:00.000Z', false)], nextCursor: null }
          : { items: [session('s1', '2026-10-15T10:00:00.000Z', true)], nextCursor: 'next-1' };
      }
      return {
        sheet: null,
        nextWorkoutId: null,
        openSession: null,
        recentSessions: [],
        entitlements: { POSTURE_ASSESSMENT: false, SKINFOLD_ASSESSMENT: false },
      };
    });
    const { container: el } = renderTab();
    expect(await screen.findByText('Treino A')).toBeInTheDocument();
    expect(screen.getByText(/2 série\(s\) · Esforço 8\/10/)).toBeInTheDocument();
    await expectNoA11yViolations(el);
    await userEvent.click(screen.getByText('Ver séries'));
    const rows = screen.getAllByText(/^Série \d:/);
    expect(rows.map((r) => r.textContent)).toEqual([
      'Série 1: 10 rep. x 20 kg',
      'Série 2: 8 rep. x 22.5 kg',
    ]);
    await userEvent.click(screen.getByRole('button', { name: 'Carregar mais' }));
    expect(await screen.findByText(/Em andamento/)).toBeInTheDocument();
    expect(get).toHaveBeenCalledWith(expect.stringContaining('cursor=next-1'), expect.anything());
    expect(screen.queryByRole('button', { name: 'Carregar mais' })).not.toBeInTheDocument();
  });

  it('shows the empty state without sessions', async () => {
    get.mockResolvedValue({ items: [], nextCursor: null });
    renderTab();
    expect(
      await screen.findByRole('heading', { name: 'Nenhum treino registrado' }),
    ).toBeInTheDocument();
  });
});
