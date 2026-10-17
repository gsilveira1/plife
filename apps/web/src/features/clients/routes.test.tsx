import { QueryClientProvider } from '@tanstack/react-query';
import {
  Outlet,
  RouterProvider,
  createMemoryHistory,
  createRootRoute,
  createRouter,
} from '@tanstack/react-router';
import { render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it } from 'vitest';
import type { AuthUser } from '@personallife/contracts';
import { createAuthStore } from '../../stores/authStore.ts';
import type { Container } from '../../services/container.ts';
import { clientsRoutes } from './routes.tsx';
import { fakeContainer, sampleClient, sampleSummary } from './testing.tsx';

const trainerUser: AuthUser = {
  id: sampleClient().trainerId,
  email: 'ana@example.com',
  name: 'Ana',
  mfaEnabled: false,
  memberships: [],
  permissions: ['client:read:own', 'client:write', 'training-log:read'],
  tenantId: sampleClient().tenantId,
};

let setup: ReturnType<typeof fakeContainer>;

beforeEach(() => {
  setup = fakeContainer();
  const ports = { http: () => setup.container.http, telemetry: () => setup.container.telemetry };
  (setup.container as Container).authStore = createAuthStore(ports);
  setup.container.authStore.getState().setSession('tok', 900, trainerUser);
});

/** The orchestrator wires the routes under the trainer root; this test uses a bare root with the same basepath. */
function mount(path: string) {
  const rootRoute = createRootRoute({ component: () => <Outlet /> });
  const router = createRouter({
    routeTree: rootRoute.addChildren(clientsRoutes(() => rootRoute, setup.container)),
    basepath: '/app',
    history: createMemoryHistory({ initialEntries: [path] }),
  });
  return render(
    <QueryClientProvider client={setup.container.queryClient}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  );
}

describe('clientsRoutes', () => {
  it('replaces the /clients placeholder with the list page', async () => {
    setup.http.get.mockResolvedValue({ items: [sampleSummary()], nextCursor: null });
    mount('/app/clients');
    expect(await screen.findByRole('link', { name: 'Abrir Ana Silva' })).toHaveAttribute(
      'href',
      `/app/clients/${sampleSummary().id}`,
    );
    expect(screen.getByRole('heading', { level: 1, name: 'Clientes' })).toBeInTheDocument();
  });

  it('mounts the detail route with the id parameter', async () => {
    setup.http.get.mockResolvedValue(sampleClient());
    mount(`/app/clients/${sampleClient().id}`);
    expect(await screen.findByRole('heading', { level: 1, name: 'Ana Silva' })).toBeInTheDocument();
    expect(setup.http.get).toHaveBeenCalledWith(
      `/v1/clients/${sampleClient().id}`,
      expect.anything(),
    );
  });

  it('mounts the create route', async () => {
    mount('/app/clients/new');
    expect(
      await screen.findByRole('heading', { level: 1, name: 'Novo cliente' }),
    ).toBeInTheDocument();
  });
});
