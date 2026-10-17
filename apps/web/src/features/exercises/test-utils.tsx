/**
 * Test support of the trainer features: a fake container with a scripted `http`, and a memory router
 * that mounts the route trees of a feature under a bare root (no shell).
 */
import { QueryClient } from '@tanstack/react-query';
import {
  createMemoryHistory,
  createRootRoute,
  createRouter,
  Outlet,
  RouterProvider,
  type AnyRoute,
} from '@tanstack/react-router';
import { render } from '@testing-library/react';
import type { AuthUser } from '@personallife/contracts';
import { vi } from 'vitest';
import { AppProviders } from '../../app/AppProviders.tsx';
import { setContainer, type Container } from '../../services/container.ts';
import type { HttpClient } from '../../services/http.ts';
import { noopTelemetry } from '../../services/telemetry.ts';
import { createAuthStore } from '../../stores/authStore.ts';
import { createSyncStore } from '../../stores/syncStore.ts';
import { createUiStore } from '../../stores/uiStore.ts';

// jsdom has no `HTMLDialogElement.showModal/close`; the `Modal` component calls them.
if (typeof HTMLDialogElement !== 'undefined') {
  const proto = HTMLDialogElement.prototype as HTMLDialogElement & { showModal?: () => void };
  if (typeof proto.showModal !== 'function') {
    proto.showModal = function showModal(this: HTMLDialogElement) {
      this.setAttribute('open', '');
    };
  }
  if (typeof proto.close !== 'function') {
    proto.close = function close(this: HTMLDialogElement) {
      this.removeAttribute('open');
      this.dispatchEvent(new Event('close'));
    };
  }
}

export const TRAINER_ID = '6f1c2e3a-5b7d-4c8e-9f0a-1b2c3d4e5f60';
export const TENANT_ID = '6f1c2e3a-5b7d-4c8e-9f0a-1b2c3d4e5f61';

export const trainerUser: AuthUser = {
  id: TRAINER_ID,
  email: 'ana@example.com',
  name: 'Ana',
  mfaEnabled: false,
  memberships: [
    {
      tenantId: TENANT_ID,
      tenantName: 'Ana',
      plan: 'FREE',
      roleKey: 'TRAINER',
      roleScope: 'TENANT',
    },
  ],
  permissions: [
    'client:read:own',
    'sheet:read',
    'sheet:write',
    'sheet:activate',
    'exercise:read',
    'exercise:write',
    'training-log:read',
  ],
  tenantId: TENANT_ID,
};

type AnyFn = (...args: never[]) => unknown;

export interface FakeHttp {
  request: ReturnType<typeof vi.fn<AnyFn>>;
  get: ReturnType<typeof vi.fn<AnyFn>>;
  post: ReturnType<typeof vi.fn<AnyFn>>;
  put: ReturnType<typeof vi.fn<AnyFn>>;
  patch: ReturnType<typeof vi.fn<AnyFn>>;
  delete: ReturnType<typeof vi.fn<AnyFn>>;
}

export function fakeHttp(): FakeHttp {
  const http = {
    request: vi.fn(),
    get: vi.fn(),
    post: vi.fn(),
    put: vi.fn(),
    patch: vi.fn(),
    delete: vi.fn(),
  };
  return http as unknown as FakeHttp;
}

export function makeContainer(http: FakeHttp, permissions = trainerUser.permissions): Container {
  const telemetry = noopTelemetry();
  const client = http as unknown as HttpClient;
  const container = {
    surface: 'trainer',
    http: client,
    telemetry,
    queryClient: new QueryClient({ defaultOptions: { queries: { retry: false } } }),
    authStore: createAuthStore({ http: () => client, telemetry: () => telemetry }),
    syncStore: createSyncStore(),
    uiStore: createUiStore(undefined),
  } as unknown as Container;
  container.authStore.getState().setSession('tok', 900, { ...trainerUser, permissions });
  setContainer(container);
  return container;
}

/** Mounts `routes(root, container)` at `path` inside the app providers. */
export function renderRoutes(
  container: Container,
  routes: (parent: () => AnyRoute, container: Container) => AnyRoute[],
  path: string,
) {
  const rootRoute = createRootRoute({ component: () => <Outlet /> });
  const routeTree = rootRoute.addChildren(routes(() => rootRoute, container));
  const router = createRouter({
    routeTree,
    history: createMemoryHistory({ initialEntries: [path] }),
  });
  const view = render(
    <AppProviders container={container}>
      <RouterProvider router={router} />
    </AppProviders>,
  );
  return { ...view, router };
}
