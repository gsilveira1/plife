import { render, screen } from '@testing-library/react';
import { createRoute, redirect, RouterProvider, type AnyRoute } from '@tanstack/react-router';
import { QueryClient } from '@tanstack/react-query';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { AuthUser } from '@personallife/contracts';
import { createAuthStore } from '../stores/authStore.ts';
import { createSyncStore } from '../stores/syncStore.ts';
import { createUiStore } from '../stores/uiStore.ts';
import { noopTelemetry } from '../services/telemetry.ts';
import { setContainer, type Container } from '../services/container.ts';
import type { HttpClient } from '../services/http.ts';
import { Placeholder } from '../features/shell/Placeholder.tsx';
import { ADMIN_SECTIONS, adminNavItems, createAdminRouter } from './admin.tsx';
import { requirePermission } from './guards.ts';
import {
  createTrainerRouter,
  TRAINER_SECTIONS,
  trainerNavItems,
  type RouteFactory,
} from './trainer.tsx';

interface StubSection {
  path: string;
  title: () => string;
  permission?: Parameters<typeof requirePermission>[2];
}

/**
 * A stub feature: one heading page for each navigation section, with the same guard as the real
 * features (a forbidden route gets a toast and goes to `/`). The real pages need the API.
 */
function stubFeature(sections: StubSection[], toastKey: string): RouteFactory {
  return (parent: () => AnyRoute, c: Container) =>
    sections
      .filter((section) => section.path !== '/account')
      .map((section) =>
        createRoute({
          getParentRoute: parent,
          path: section.path,
          beforeLoad: () => {
            if (!section.permission) return;
            const result = requirePermission(
              c.authStore.getState(),
              section.path,
              section.permission,
              '/',
            );
            if (!result.allow && result.reason === 'forbidden') {
              c.uiStore.getState().pushToast(toastKey, 'warning');
              throw redirect({ to: result.redirectTo });
            }
          },
          component: () => <Placeholder title={section.title()} />,
        }),
      );
}

const trainerStub = stubFeature(TRAINER_SECTIONS, 'Sua conta não tem acesso a esta área.');
const adminStub = stubFeature(ADMIN_SECTIONS, 'forbidden');

const trainerUser: AuthUser = {
  id: '6f1c2e3a-5b7d-4c8e-9f0a-1b2c3d4e5f60',
  email: 'ana@example.com',
  name: 'Ana',
  mfaEnabled: false,
  memberships: [
    {
      tenantId: '6f1c2e3a-5b7d-4c8e-9f0a-1b2c3d4e5f61',
      tenantName: 'Ana',
      plan: 'FREE',
      roleKey: 'TRAINER',
      roleScope: 'TENANT',
    },
  ],
  permissions: ['client:read:own', 'sheet:read', 'exercise:read', 'training-log:read'],
  tenantId: '6f1c2e3a-5b7d-4c8e-9f0a-1b2c3d4e5f61',
};

let container: Container;

beforeEach(() => {
  const http = {} as HttpClient;
  const telemetry = noopTelemetry();
  container = {
    surface: 'trainer',
    http,
    telemetry,
    queryClient: new QueryClient(),
    authStore: createAuthStore({ http: () => http, telemetry: () => telemetry }),
    syncStore: createSyncStore(),
    uiStore: createUiStore(undefined),
  } as unknown as Container;
  setContainer(container);
  window.history.replaceState(null, '', '/app/');
});

describe('route wiring', () => {
  it('mounts the feature routes of every slice in the trainer area', () => {
    const paths = Object.keys(createTrainerRouter(container).routesByPath);
    for (const path of [
      '/dashboard',
      '/clients',
      '/clients/$clientId',
      '/clients/$clientId/sessions',
      '/clients/$clientId/anamneses',
      '/clients/$clientId/assessments',
      '/clients/$clientId/sheets',
      '/sheets/$sheetId/edit',
      '/exercises',
      '/anamnesis-templates',
      '/assessments/$assessmentId',
      '/account',
    ])
      expect(paths).toContain(path);
    for (const section of TRAINER_SECTIONS) expect(paths).toContain(section.path);
  });

  it('mounts every admin page and has a route for each navigation entry', () => {
    const paths = Object.keys(createAdminRouter(container).routesByPath);
    for (const section of ADMIN_SECTIONS) expect(paths).toContain(section.path);
  });
});

describe('trainer router', () => {
  it('renders the shell with the sections the user can access', async () => {
    container.authStore.getState().setSession('tok', 900, trainerUser);
    const router = createTrainerRouter(container, [trainerStub]);
    render(<RouterProvider router={router} />);
    expect(
      await screen.findByRole('navigation', { name: 'Navegação principal' }),
    ).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Clientes' })).toHaveAttribute('href', '/app/clients');
    expect(screen.getByRole('heading', { level: 1, name: 'Painel' })).toBeInTheDocument();
  });

  it('hides the sections without permission from the navigation', () => {
    const can = (p: string) => p === 'client:read:own';
    expect(trainerNavItems(can as never).map((i) => i.label)).toEqual(['Clientes', 'Conta']);
  });

  it('redirects an anonymous user to the login page with next', async () => {
    container.authStore.getState().clearSession();
    const assign = vi.fn();
    const original = window.location;
    Object.defineProperty(window, 'location', {
      value: { ...original, assign, pathname: '/app/', search: '', href: 'http://localhost/app/' },
      writable: true,
      configurable: true,
    });
    const router = createTrainerRouter(container, [trainerStub]);
    render(<RouterProvider router={router} />);
    await vi.waitFor(() => expect(assign).toHaveBeenCalledWith('/login?next=%2Fapp%2F'));
    Object.defineProperty(window, 'location', {
      value: original,
      writable: true,
      configurable: true,
    });
  });

  it('redirects a route without permission to the home with a toast', async () => {
    window.history.replaceState(null, '', '/app/sheets');
    container.authStore
      .getState()
      .setSession('tok', 900, { ...trainerUser, permissions: ['training-log:read'] });
    const router = createTrainerRouter(container, [trainerStub]);
    render(<RouterProvider router={router} />);
    expect(await screen.findByRole('heading', { level: 1, name: 'Painel' })).toBeInTheDocument();
    expect(container.uiStore.getState().toasts[0]?.message).toBe(
      'Sua conta não tem acesso a esta área.',
    );
  });
});

describe('admin router', () => {
  it('sends a trainer without platform membership to /app', async () => {
    window.history.replaceState(null, '', '/admin/');
    container.authStore.getState().setSession('tok', 900, trainerUser);
    const assign = vi.fn();
    const original = window.location;
    Object.defineProperty(window, 'location', {
      value: {
        ...original,
        assign,
        pathname: '/admin/',
        search: '',
        href: 'http://localhost/admin/',
      },
      writable: true,
      configurable: true,
    });
    const router = createAdminRouter(container, [adminStub]);
    render(<RouterProvider router={router} />);
    await vi.waitFor(() => expect(assign).toHaveBeenCalledWith('/app'));
    Object.defineProperty(window, 'location', {
      value: original,
      writable: true,
      configurable: true,
    });
  });

  it('opens the first allowed section for a platform member', async () => {
    window.history.replaceState(null, '', '/admin/');
    container.authStore.getState().setSession('tok', 900, {
      ...trainerUser,
      tenantId: null,
      memberships: [
        {
          tenantId: null,
          tenantName: null,
          plan: null,
          roleKey: 'PLATFORM_SUPPORT',
          roleScope: 'PLATFORM',
        },
      ],
      permissions: ['platform:tenants:read', 'platform:audit:read'],
    });
    const router = createAdminRouter(container, [adminStub]);
    render(<RouterProvider router={router} />);
    expect(
      await screen.findByRole('heading', { level: 1, name: 'Visão geral' }),
    ).toBeInTheDocument();
    expect(adminNavItems((p) => p === 'platform:audit:read').map((i) => i.label)).toEqual([
      'Auditoria',
    ]);
  });
});
