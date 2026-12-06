import { render, screen, within } from '@testing-library/react';
import { createRoute, redirect, RouterProvider, type AnyRoute } from '@tanstack/react-router';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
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

/** The islands render the router inside `AppProviders`; the shell needs the query client. */
function renderRouter(router: Parameters<typeof RouterProvider>[0]['router']) {
  return render(
    <QueryClientProvider client={container.queryClient}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  );
}

beforeEach(() => {
  // The trainer shell has the notice bell: it reads the notice count.
  const http = { get: () => Promise.resolve({ unread: 0 }) } as unknown as HttpClient;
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
      '/account/plans',
    ])
      expect(paths).toContain(path);
    for (const section of TRAINER_SECTIONS) expect(paths).toContain(section.path);
  });

  it('mounts every admin page and has a route for each navigation entry', () => {
    const paths = Object.keys(createAdminRouter(container).routesByPath);
    for (const section of ADMIN_SECTIONS) expect(paths).toContain(section.path);
    expect(paths).toContain('/more');
  });
});

/**
 * P2-W1: the maximum number of items in a bottom bar. The layout check (Playwright, 320 to 414 px)
 * showed that six items with labels as wide as "Exercícios" fit 320 px. More items go off the screen.
 */
const MAX_BOTTOM_BAR_ITEMS = 6;

const allPermissions = () => true;

describe('bottom bar size (P2-W1)', () => {
  it('the trainer bar has no more items than fit on a 320 px phone', () => {
    expect(trainerNavItems(allPermissions).length).toBeLessThanOrEqual(MAX_BOTTOM_BAR_ITEMS);
  });

  it('the admin bar has no more items than fit on a 320 px phone', () => {
    const inBottomBar = adminNavItems(allPermissions).filter((item) => item.only !== 'side');
    expect(inBottomBar.length).toBeLessThanOrEqual(MAX_BOTTOM_BAR_ITEMS);
  });
});

describe('trainer router', () => {
  it('P2-W1/W2: the Conta page links to the platform plans, and the two plan links have different names', async () => {
    window.history.replaceState(null, '', '/app/account');
    container.authStore.getState().setSession('tok', 900, {
      ...trainerUser,
      permissions: [...trainerUser.permissions, 'service-plan:read', 'tenant:read'],
    });
    const router = createTrainerRouter(container, [trainerStub]);
    renderRouter(router);
    expect(await screen.findByRole('heading', { level: 1, name: 'Conta' })).toBeInTheDocument();
    const nav = screen.getByRole('navigation', { name: 'Navegação principal' });
    expect(within(nav).queryByRole('link', { name: 'Planos da plataforma' })).toBeNull();
    expect(within(nav).getByRole('link', { name: 'Planos de serviço' })).toHaveAttribute(
      'href',
      '/app/service-plans',
    );
    const main = screen.getByRole('main');
    expect(within(main).getByRole('link', { name: 'Planos da plataforma' })).toHaveAttribute(
      'href',
      '/app/account/plans',
    );
    expect(screen.queryAllByRole('link', { name: 'Planos' })).toEqual([]);
  });

  it('P2-W1: the Conta page hides a link that the user cannot open', async () => {
    window.history.replaceState(null, '', '/app/account');
    container.authStore.getState().setSession('tok', 900, trainerUser);
    const router = createTrainerRouter(container, [trainerStub]);
    renderRouter(router);
    expect(await screen.findByRole('heading', { level: 1, name: 'Conta' })).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'Planos da plataforma' })).toBeNull();
  });

  it('renders the shell with the sections the user can access', async () => {
    container.authStore.getState().setSession('tok', 900, trainerUser);
    const router = createTrainerRouter(container, [trainerStub]);
    renderRouter(router);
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
    renderRouter(router);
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
    renderRouter(router);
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
    renderRouter(router);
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
    renderRouter(router);
    expect(
      await screen.findByRole('heading', { level: 1, name: 'Visão geral' }),
    ).toBeInTheDocument();
    expect(adminNavItems((p) => p === 'platform:audit:read').map((i) => i.label)).toEqual([
      'Auditoria',
      'Mais',
    ]);
  });

  it('P2-W1: the "Mais" page links to the sections that are not in the phone bar', async () => {
    window.history.replaceState(null, '', '/admin/more');
    container.authStore.getState().setSession('tok', 900, {
      ...trainerUser,
      tenantId: null,
      memberships: [
        {
          tenantId: null,
          tenantName: null,
          plan: null,
          roleKey: 'PLATFORM_ADMIN',
          roleScope: 'PLATFORM',
        },
      ],
      permissions: ['platform:tenants:read', 'platform:audit:read', 'platform:jobs:read'],
    });
    const router = createAdminRouter(container, [adminStub]);
    renderRouter(router);
    expect(
      await screen.findByRole('heading', { level: 1, name: 'Mais áreas' }),
    ).toBeInTheDocument();
    const links = within(screen.getByRole('main')).getAllByRole('link', {
      name: /Auditoria|Tarefas/,
    });
    expect(links.map((link) => link.getAttribute('href'))).toEqual(['/admin/audit', '/admin/jobs']);
    const more = within(screen.getByRole('navigation', { name: 'Navegação principal' })).getByRole(
      'link',
      { name: 'Mais' },
    );
    expect(more).toHaveAttribute('aria-current', 'page');
  });
});
