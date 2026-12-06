import type { NoticeDto } from '@personallife/contracts';
import {
  createMemoryHistory,
  createRootRoute,
  createRoute,
  createRouter,
  Outlet,
  RouterProvider,
} from '@tanstack/react-router';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { AppProviders } from '../../app/AppProviders.tsx';
import { expectNoA11yViolations } from '../../test/axe.ts';
import { fakeHttp, makeContainer, type FakeHttp } from '../exercises/test-utils.tsx';
import { PHONE_QUERY } from './media.ts';
import { NoticeBell } from './NoticeBell.tsx';
import { makeNotice } from './testing.ts';

interface Server {
  count: number | Error;
  unread: NoticeDto[] | Error;
  all: NoticeDto[];
}

let server: Server;
let http: FakeHttp;

function serve(path: string): Promise<unknown> {
  if (path === '/v1/notices/count') {
    return server.count instanceof Error
      ? Promise.reject(server.count)
      : Promise.resolve({ unread: server.count });
  }
  if (path.startsWith('/v1/notices?')) {
    const tab = new URLSearchParams(path.split('?')[1]).get('tab');
    const items = tab === 'all' ? server.all : server.unread;
    return items instanceof Error
      ? Promise.reject(items)
      : Promise.resolve({ items, nextCursor: null });
  }
  return Promise.reject(new Error(`unexpected GET ${path}`));
}

function renderBell() {
  http = fakeHttp();
  http.get.mockImplementation(((path: string) => serve(path)) as never);
  http.post.mockResolvedValue(undefined as never);
  const container = makeContainer(http);
  const root = createRootRoute({
    component: () => (
      <div>
        <header>
          <NoticeBell />
        </header>
        <button type="button">Fora do painel</button>
        <main>
          <Outlet />
        </main>
      </div>
    ),
  });
  const home = createRoute({
    getParentRoute: () => root,
    path: '/',
    component: () => <h1>Início</h1>,
  });
  const anamnesis = createRoute({
    getParentRoute: () => root,
    path: '/anamneses/$anamnesisId',
    component: () => <h1>Anamnese</h1>,
  });
  const router = createRouter({
    routeTree: root.addChildren([home, anamnesis]),
    history: createMemoryHistory({ initialEntries: ['/'] }),
  });
  const view = render(
    <AppProviders container={container}>
      <RouterProvider router={router} />
    </AppProviders>,
  );
  return { ...view, router, appContainer: container };
}

/** Makes `matchMedia` answer as a phone viewport (below the `md` breakpoint). */
function usePhoneViewport() {
  const original = window.matchMedia;
  beforeEach(() => {
    window.matchMedia = ((query: string) => ({
      matches: query === PHONE_QUERY,
      media: query,
      onchange: null,
      addEventListener: () => undefined,
      removeEventListener: () => undefined,
      addListener: () => undefined,
      removeListener: () => undefined,
      dispatchEvent: () => false,
    })) as typeof window.matchMedia;
  });
  afterEach(() => {
    window.matchMedia = original;
  });
}

async function openPanel() {
  const user = userEvent.setup();
  const bell = await screen.findByRole('button', { name: /^Avisos/ });
  await user.click(bell);
  const panel = await screen.findByRole('dialog', { name: 'Avisos' });
  return { user, bell, panel };
}

beforeEach(() => {
  server = { count: 0, unread: [], all: [] };
});

describe('NoticeBell: count', () => {
  it('hides the badge when the count is 0', async () => {
    renderBell();
    const bell = await screen.findByRole('button', { name: 'Avisos' });
    expect(bell).not.toHaveTextContent(/\d/);
  });

  it('shows the count from 1 to 9 and puts it in the accessible name', async () => {
    server.count = 3;
    renderBell();
    const bell = await screen.findByRole('button', { name: 'Avisos, 3 não lidos' });
    expect(bell).toHaveTextContent('3');
  });

  it('shows "9+" above 9 and keeps the real count in the accessible name', async () => {
    server.count = 12;
    renderBell();
    const bell = await screen.findByRole('button', { name: 'Avisos, 12 não lidos' });
    expect(bell).toHaveTextContent('9+');
  });

  it('shows an error with a retry when the count fails, and the bell stays usable', async () => {
    server.count = new Error('network');
    const { panel } = await (async () => {
      renderBell();
      return openPanel();
    })();
    expect(
      await within(panel).findByText('Não foi possível atualizar o contador de avisos.'),
    ).toBeInTheDocument();
    server.count = 2;
    await userEvent.click(within(panel).getAllByRole('button', { name: 'Tentar de novo' })[0]!);
    expect(await screen.findByRole('button', { name: 'Avisos, 2 não lidos' })).toBeInTheDocument();
  });
});

describe('NoticeBell: panel', () => {
  it('moves the focus into the panel, closes on Escape, and returns the focus to the bell', async () => {
    renderBell();
    const { user, bell, panel } = await openPanel();
    expect(bell).toHaveAttribute('aria-expanded', 'true');
    await waitFor(() => expect(panel).toContainElement(document.activeElement as HTMLElement));
    await user.keyboard('{Escape}');
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(bell).toHaveFocus();
    expect(bell).toHaveAttribute('aria-expanded', 'false');
  });

  it('closes on a click outside the panel', async () => {
    renderBell();
    const { user } = await openPanel();
    await user.click(screen.getByRole('button', { name: 'Fora do painel' }));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('is a non-modal popover on desktop: no "Fechar" button and no aria-modal', async () => {
    renderBell();
    const { panel } = await openPanel();
    expect(panel).not.toHaveAttribute('aria-modal');
    expect(within(panel).queryByRole('button', { name: 'Fechar' })).not.toBeInTheDocument();
  });

  it('shows the empty state', async () => {
    renderBell();
    const { panel } = await openPanel();
    expect(await within(panel).findByText('Nenhum aviso novo. Tudo em dia.')).toBeInTheDocument();
  });

  it('shows an error with a retry when the list fails', async () => {
    server.unread = new Error('network');
    renderBell();
    const { user, panel } = await openPanel();
    expect(
      await within(panel).findByText('Não foi possível carregar os avisos.'),
    ).toBeInTheDocument();
    server.unread = [makeNotice({ clientName: 'Bruno' })];
    await user.click(within(panel).getByRole('button', { name: 'Tentar de novo' }));
    expect(await within(panel).findByText('Bruno respondeu a anamnese')).toBeInTheDocument();
  });

  it('has no axe violations with the panel open', async () => {
    server.count = 1;
    server.unread = [makeNotice({ type: 'MEDICAL_CLEARANCE', urgent: true })];
    const { container } = renderBell();
    const { panel } = await openPanel();
    await within(panel).findByText(/PAR-Q\+/);
    await expectNoA11yViolations(container);
  });
});

describe('NoticeBell: phone panel (AV-W1)', () => {
  usePhoneViewport();

  it('is a modal dialog with an accessible name', async () => {
    renderBell();
    const { panel } = await openPanel();
    expect(panel).toHaveAttribute('aria-modal', 'true');
    expect(panel).toHaveAccessibleName('Avisos');
  });

  it('keeps the Tab focus inside the panel: Tab on the last item goes to the first item', async () => {
    server.count = 1;
    server.unread = [makeNotice({ clientName: 'Ana' })];
    renderBell();
    const { user, panel } = await openPanel();
    await within(panel).findByText('Ana respondeu a anamnese');
    const close = within(panel).getByRole('button', { name: 'Fechar' });
    const markAll = within(panel).getByRole('button', { name: 'Marcar todos como lidos' });

    markAll.focus();
    await user.tab();
    expect(close).toHaveFocus();
    await user.tab({ shift: true });
    expect(markAll).toHaveFocus();

    // A full cycle of Tab never leaves the panel.
    for (let step = 0; step < 6; step += 1) {
      await user.tab();
      expect(panel).toContainElement(document.activeElement as HTMLElement);
    }
  });

  it('Shift+Tab from the title (the first focus) goes to the last item of the panel', async () => {
    renderBell();
    const { user, panel } = await openPanel();
    await waitFor(() => expect(within(panel).getByRole('heading')).toHaveFocus());
    await user.tab({ shift: true });
    expect(within(panel).getByRole('button', { name: 'Marcar todos como lidos' })).toHaveFocus();
  });

  it('closes with the "Fechar" button and returns the focus to the bell', async () => {
    renderBell();
    const { user, bell, panel } = await openPanel();
    await user.click(within(panel).getByRole('button', { name: 'Fechar' }));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(bell).toHaveFocus();
  });

  it('closes on Escape and returns the focus to the bell', async () => {
    renderBell();
    const { user, bell } = await openPanel();
    await user.keyboard('{Escape}');
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(bell).toHaveFocus();
  });

  it('has no axe violations with the panel open', async () => {
    server.count = 1;
    server.unread = [makeNotice({ type: 'MEDICAL_CLEARANCE', urgent: true })];
    const { container } = renderBell();
    const { panel } = await openPanel();
    await within(panel).findByText(/PAR-Q\+/);
    await expectNoA11yViolations(container);
  });
});

describe('NoticeBell: tabs', () => {
  it('opens on "Não lidos (N)" and moves to "Todos" with the arrow key', async () => {
    server.count = 2;
    server.unread = [makeNotice({ clientName: 'Ana' })];
    server.all = [
      makeNotice({ clientName: 'Ana' }),
      makeNotice({
        clientName: 'Bruno',
        type: 'ANAMNESIS_EXPIRED',
        readAt: '2026-12-06T10:00:00.000Z',
      }),
    ];
    renderBell();
    const { user, panel } = await openPanel();
    const unreadTab = within(panel).getByRole('tab', { name: 'Não lidos (2)' });
    expect(unreadTab).toHaveAttribute('aria-selected', 'true');
    expect(await within(panel).findByText('Ana respondeu a anamnese')).toBeInTheDocument();
    expect(within(panel).queryByText(/Bruno/)).not.toBeInTheDocument();

    unreadTab.focus();
    await user.keyboard('{ArrowRight}');
    const allTab = within(panel).getByRole('tab', { name: 'Todos' });
    expect(allTab).toHaveAttribute('aria-selected', 'true');
    expect(allTab).toHaveFocus();
    expect(
      await within(panel).findByText('A anamnese de Bruno expirou sem resposta'),
    ).toBeInTheDocument();
    expect(http.get).toHaveBeenCalledWith(expect.stringContaining('tab=all'), expect.anything());
  });

  it('shows a resolved row with strikethrough and dimmed text in "Todos"', async () => {
    server.all = [
      makeNotice({
        clientName: 'Ana',
        type: 'MEDICAL_CLEARANCE',
        urgent: true,
        readAt: '2026-12-06T11:55:00.000Z',
        resolvedAt: '2026-12-06T11:55:00.000Z',
      }),
    ];
    renderBell();
    const { user, panel } = await openPanel();
    await user.click(within(panel).getByRole('tab', { name: 'Todos' }));
    const text = await within(panel).findByText(/Ana respondeu "sim"/);
    expect(text).toHaveClass('line-through', 'text-text-muted');
    const row = text.closest('li')!;
    expect(within(row).getByText('resolvido')).toBeInTheDocument();
    expect(within(row).queryByText('urgente')).not.toBeInTheDocument();
    expect(within(row).queryByText('não lido')).not.toBeInTheDocument();
  });

  it('shows the type icon, the urgent badge, the unread mark, and "Aluno removido"', async () => {
    server.count = 1;
    server.unread = [makeNotice({ type: 'MEDICAL_CLEARANCE', urgent: true, clientName: null })];
    renderBell();
    const { panel } = await openPanel();
    const text = await within(panel).findByText(
      'Aluno removido respondeu "sim" no PAR-Q+: precisa de liberação médica',
    );
    const row = text.closest('li')!;
    expect(within(row).getByText('urgente')).toBeInTheDocument();
    expect(within(row).getByText('não lido')).toBeInTheDocument();
    expect(within(row).getByText('⚕️')).toHaveAttribute('aria-hidden', 'true');
    expect(within(row).getByText(/^há \d+|agora/)).toBeInTheDocument();
  });
});

describe('NoticeBell: actions', () => {
  it('marks the notice as read, goes to its target, and closes the panel', async () => {
    const notice = makeNotice({
      type: 'MEDICAL_CLEARANCE',
      urgent: true,
      anamnesisId: '22222222-2222-4222-8222-222222222222',
    });
    server.count = 1;
    server.unread = [notice];
    const { router } = renderBell();
    const { user, panel } = await openPanel();
    await user.click(await within(panel).findByRole('button', { name: /PAR-Q\+/ }));
    await waitFor(() =>
      expect(router.state.location.pathname).toBe(
        '/anamneses/22222222-2222-4222-8222-222222222222',
      ),
    );
    expect(http.post).toHaveBeenCalledWith(`/v1/notices/${notice.id}/read`);
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(await screen.findByRole('heading', { name: 'Anamnese' })).toBeInTheDocument();
  });

  it('marks all as read and reads the count and the list again', async () => {
    server.count = 2;
    server.unread = [makeNotice({ clientName: 'Ana' }), makeNotice({ clientName: 'Bruno' })];
    renderBell();
    const { user, panel } = await openPanel();
    await within(panel).findByText('Ana respondeu a anamnese');
    server.count = 0;
    server.unread = [];
    await user.click(within(panel).getAllByRole('button', { name: 'Marcar todos como lidos' })[0]!);
    expect(http.post).toHaveBeenCalledWith('/v1/notices/read-all');
    expect(await within(panel).findByText('Nenhum aviso novo. Tudo em dia.')).toBeInTheDocument();
    expect(await screen.findByRole('button', { name: 'Avisos' })).toBeInTheDocument();
    expect(within(panel).getByRole('tab', { name: 'Não lidos (0)' })).toBeInTheDocument();
  });

  it('AV-T2: a failed "mark read" shows a warning toast and still opens the target page', async () => {
    const notice = makeNotice({
      type: 'MEDICAL_CLEARANCE',
      urgent: true,
      anamnesisId: '22222222-2222-4222-8222-222222222222',
    });
    server.count = 1;
    server.unread = [notice];
    const { router, appContainer } = renderBell();
    http.post.mockRejectedValue(new Error('network') as never);
    const { user, panel } = await openPanel();
    await user.click(await within(panel).findByRole('button', { name: /PAR-Q\+/ }));
    await waitFor(() =>
      expect(router.state.location.pathname).toBe(
        '/anamneses/22222222-2222-4222-8222-222222222222',
      ),
    );
    expect(appContainer.uiStore.getState().toasts).toEqual([
      expect.objectContaining({
        message: 'Não foi possível marcar o aviso como lido.',
        kind: 'warning',
      }),
    ]);
  });

  it('AV-T2: a failed "Marcar todos como lidos" shows an error toast and keeps the list', async () => {
    server.count = 1;
    server.unread = [makeNotice({ clientName: 'Ana' })];
    const { appContainer } = renderBell();
    http.post.mockRejectedValue(new Error('network') as never);
    const { user, panel } = await openPanel();
    await within(panel).findByText('Ana respondeu a anamnese');
    await user.click(within(panel).getByRole('button', { name: 'Marcar todos como lidos' }));
    await waitFor(() =>
      expect(appContainer.uiStore.getState().toasts).toEqual([
        expect.objectContaining({
          message: 'Não foi possível marcar os avisos como lidos.',
          kind: 'error',
        }),
      ]),
    );
    expect(within(panel).getByText('Ana respondeu a anamnese')).toBeInTheDocument();
    expect(screen.getByRole('dialog')).toBeInTheDocument();
  });
});
