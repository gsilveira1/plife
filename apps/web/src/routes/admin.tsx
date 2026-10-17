/**
 * Route tree of the admin console (`/admin`). Requires a platform membership (RN05).
 */
import {
  createBrowserHistory,
  createRootRoute,
  createRoute,
  createRouter,
  redirect,
  type AnyRoute,
} from '@tanstack/react-router';
import type { Permission } from '@personallife/authz';
import type { NavItem } from '../components/NavBar.tsx';
import { t } from '../i18n/index.ts';
import type { Container } from '../services/container.ts';
import { Placeholder } from '../features/shell/Placeholder.tsx';
import { Shell } from '../features/shell/Shell.tsx';
import { requirePermission, requirePlatform } from './guards.ts';

export const ADMIN_BASE = '/admin';

interface Section {
  path: string;
  label: () => string;
  title: () => string;
  permission: Permission;
}

export const ADMIN_SECTIONS: Section[] = [
  {
    path: '/tenants',
    label: () => t('nav.tenants'),
    title: () => t('admin.tenantsTitle'),
    permission: 'platform:tenants:read',
  },
  {
    path: '/users',
    label: () => t('nav.users'),
    title: () => t('admin.usersTitle'),
    permission: 'platform:users:manage',
  },
  {
    path: '/library',
    label: () => t('nav.library'),
    title: () => t('admin.libraryTitle'),
    permission: 'platform:exercise-library:manage',
  },
  {
    path: '/audit',
    label: () => t('nav.audit'),
    title: () => t('admin.auditTitle'),
    permission: 'platform:audit:read',
  },
  {
    path: '/config',
    label: () => t('nav.config'),
    title: () => t('admin.configTitle'),
    permission: 'platform:config:manage',
  },
];

export function adminNavItems(can: (p: Permission) => boolean): NavItem[] {
  return ADMIN_SECTIONS.filter((s) => can(s.permission)).map((s) => ({
    to: s.path,
    label: s.label(),
  }));
}

export function createAdminRouter(container: Container, extraRoutes: AnyRoute[] = []) {
  const auth = container.authStore;

  const rootRoute = createRootRoute({
    beforeLoad: ({ location }) => {
      const result = requirePlatform(auth.getState(), `${ADMIN_BASE}${location.pathname}`);
      if (!result.allow) {
        if (result.reason === 'platform-only')
          container.uiStore.getState().pushToast(t('admin.platformOnly'), 'warning');
        window.location.assign(result.redirectTo);
        throw new Error('redirect');
      }
    },
    component: function AdminRoot() {
      const can = (p: Permission) => auth.getState().can(p);
      return (
        <Shell
          title={t('admin.shellTitle')}
          items={adminNavItems(can)}
          onLogout={() => {
            void auth
              .getState()
              .logout()
              .then(() => window.location.assign('/login'));
          }}
        />
      );
    },
  });

  const indexRoute = createRoute({
    getParentRoute: () => rootRoute,
    path: '/',
    beforeLoad: () => {
      const first = ADMIN_SECTIONS.find((s) => auth.getState().can(s.permission));
      throw redirect({ to: first?.path ?? '/tenants' });
    },
  });

  const sectionRoutes = ADMIN_SECTIONS.map((section) =>
    createRoute({
      getParentRoute: () => rootRoute,
      path: section.path,
      beforeLoad: () => {
        const result = requirePermission(auth.getState(), section.path, section.permission, '/');
        if (!result.allow && result.reason === 'forbidden') {
          container.uiStore.getState().pushToast(t('common.forbidden'), 'warning');
          throw redirect({
            to: ADMIN_SECTIONS.find((s) => auth.getState().can(s.permission))?.path ?? '/tenants',
          });
        }
      },
      component: () => <Placeholder title={section.title()} />,
    }),
  );

  const routeTree = rootRoute.addChildren([indexRoute, ...sectionRoutes, ...extraRoutes]);
  return createRouter({
    routeTree,
    basepath: ADMIN_BASE,
    history: createBrowserHistory(),
    defaultNotFoundComponent: () => <Placeholder title={t('notFound.title')} />,
    defaultErrorComponent: ({ error }) => {
      container.telemetry.trackError(error, { component: 'router' });
      return <Placeholder title={t('errors.boundaryTitle')} />;
    },
  });
}
