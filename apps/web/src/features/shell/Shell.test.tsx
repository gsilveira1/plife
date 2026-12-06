import {
  createMemoryHistory,
  createRootRoute,
  createRoute,
  createRouter,
  RouterProvider,
} from '@tanstack/react-router';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useEffect, useState } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { AppProviders } from '../../app/AppProviders.tsx';
import { expectNoA11yViolations } from '../../test/axe.ts';
import { fakeHttp, makeContainer } from '../exercises/test-utils.tsx';
import { Shell } from './Shell.tsx';

/** A page that renders its heading one tick later, like a page that waits for data. */
function LatePage() {
  const [ready, setReady] = useState(false);
  useEffect(() => {
    const id = setTimeout(() => setReady(true), 0);
    return () => clearTimeout(id);
  }, []);
  return ready ? <h1>Página C</h1> : <p>Carregando</p>;
}

function renderShell(surface: 'trainer' | 'admin' = 'trainer') {
  const http = fakeHttp();
  http.get.mockResolvedValue({ unread: 0 } as never);
  const container = makeContainer(http);
  container.surface = surface;
  const root = createRootRoute({
    component: () => (
      <Shell
        title="Área do personal"
        items={[
          { to: '/a', label: 'Ir para A' },
          { to: '/b', label: 'Ir para B' },
          { to: '/c', label: 'Ir para C' },
        ]}
        onLogout={() => undefined}
      />
    ),
  });
  const page = (path: string, title: string) =>
    createRoute({ getParentRoute: () => root, path, component: () => <h1>{title}</h1> });
  const late = createRoute({ getParentRoute: () => root, path: '/c', component: LatePage });
  const router = createRouter({
    routeTree: root.addChildren([page('/a', 'Página A'), page('/b', 'Página B'), late]),
    history: createMemoryHistory({ initialEntries: ['/a'] }),
  });
  return render(
    <AppProviders container={container}>
      <RouterProvider router={router} />
    </AppProviders>,
  );
}

describe('Shell', () => {
  it('sets the document title from the h1 and does not move the focus on the first render', async () => {
    const { container } = renderShell();
    const heading = await screen.findByRole('heading', { level: 1, name: 'Página A' });
    await waitForTitle('Página A · PersonalLife');
    expect(heading).not.toHaveFocus();
    await expectNoA11yViolations(container);
  });

  it('moves the focus to the new h1 and changes the title after a route change', async () => {
    renderShell();
    await screen.findByRole('heading', { level: 1, name: 'Página A' });
    await userEvent.click(screen.getAllByRole('link', { name: 'Ir para B' })[0]!);
    const heading = await screen.findByRole('heading', { level: 1, name: 'Página B' });
    await waitForTitle('Página B · PersonalLife');
    expect(heading).toHaveFocus();
  });

  it('focuses main first and then the h1 when the page renders its h1 later', async () => {
    renderShell();
    await screen.findByRole('heading', { level: 1, name: 'Página A' });
    await userEvent.click(screen.getAllByRole('link', { name: 'Ir para C' })[0]!);
    const heading = await screen.findByRole('heading', { level: 1, name: 'Página C' });
    await waitForTitle('Página C · PersonalLife');
    expect(heading).toHaveFocus();
  });
});

describe('Shell: notice bell', () => {
  it('shows the notice bell left of the logout button in the trainer area', async () => {
    renderShell();
    const bell = await screen.findByRole('button', { name: 'Avisos' });
    const logout = screen.getByRole('button', { name: 'Sair' });
    expect(bell.compareDocumentPosition(logout) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it('does not show the notice bell in the admin area', async () => {
    renderShell('admin');
    await screen.findByRole('heading', { level: 1, name: 'Página A' });
    expect(screen.queryByRole('button', { name: /^Avisos/ })).not.toBeInTheDocument();
  });
});

async function waitForTitle(title: string) {
  await vi.waitFor(() => expect(document.title).toBe(title));
}
