import { screen } from '@testing-library/react';
import { createRootRoute, createRouter, RouterProvider, Outlet } from '@tanstack/react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { makeTestContainer, platformUser, renderWithQuery } from './test-support.tsx';
import { ADMIN_PAGES, adminHome, adminRoutes } from './routes.tsx';

let container: ReturnType<typeof makeTestContainer>;
const original = window.location;

function build(path: string) {
  window.history.replaceState(null, '', path);
  const rootRoute = createRootRoute({ component: () => <Outlet /> });
  const routeTree = rootRoute.addChildren(adminRoutes(() => rootRoute, container));
  return createRouter({ routeTree, basepath: '/admin' });
}

beforeEach(() => {
  container = makeTestContainer();
  container.get.mockResolvedValue({ items: [], nextCursor: null });
});

afterEach(() => {
  Object.defineProperty(window, 'location', {
    value: original,
    writable: true,
    configurable: true,
  });
});

describe('adminRoutes', () => {
  it('covers the eight sections with a platform permission each', () => {
    expect(ADMIN_PAGES.map((p) => p.path)).toEqual([
      '/',
      '/tenants',
      '/users',
      '/library',
      '/anamnesis-template',
      '/audit',
      '/config',
      '/jobs',
    ]);
    for (const page of ADMIN_PAGES) expect(page.permission.startsWith('platform:')).toBe(true);
  });

  it('renders the tenants page for a platform member', async () => {
    container.authStore.getState().setSession('tok', 900, platformUser);
    renderWithQuery(container, <RouterProvider router={build('/admin/tenants')} />);
    expect(await screen.findByRole('heading', { level: 1, name: 'Tenants' })).toBeInTheDocument();
  });

  it('sends a trainer without the permission to the first allowed page with a toast', async () => {
    container.authStore.getState().setSession('tok', 900, {
      ...platformUser,
      permissions: ['platform:audit:read'],
    });
    expect(adminHome(container.authStore.getState().can)).toBe('/audit');
    renderWithQuery(container, <RouterProvider router={build('/admin/tenants')} />);
    expect(await screen.findByRole('heading', { level: 1, name: 'Auditoria' })).toBeInTheDocument();
    expect(container.uiStore.getState().toasts[0]?.message).toBe(
      'Você não tem permissão para esta ação.',
    );
  });

  it('sends an anonymous user to the login page with next', async () => {
    container.authStore.getState().clearSession();
    const assign = vi.fn();
    Object.defineProperty(window, 'location', {
      value: {
        ...original,
        assign,
        pathname: '/admin/config',
        search: '',
        href: 'http://localhost/admin/config',
      },
      writable: true,
      configurable: true,
    });
    renderWithQuery(container, <RouterProvider router={build('/admin/config')} />);
    await vi.waitFor(() => expect(assign).toHaveBeenCalledWith('/login?next=%2Fconfig'));
  });
});
