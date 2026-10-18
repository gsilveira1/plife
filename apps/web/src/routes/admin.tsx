/**
 * Route tree of the admin console (`/admin`). Requires a platform membership (RN05).
 */
import { createBrowserHistory, createRootRoute, createRouter } from '@tanstack/react-router';
import type { Permission } from '@personallife/authz';
import type { NavItem } from '../components/NavBar.tsx';
import { t } from '../i18n/index.ts';
import type { Container } from '../services/container.ts';
import { Placeholder } from '../features/shell/Placeholder.tsx';
import { Shell } from '../features/shell/Shell.tsx';
import { adminRoutes } from '../features/admin/routes.tsx';
import { requirePlatform } from './guards.ts';
import type { RouteFactory } from './trainer.tsx';

export const ADMIN_BASE = '/admin';

interface Section {
  path: string;
  label: () => string;
  title: () => string;
  permission: Permission;
}

export const ADMIN_SECTIONS: Section[] = [
  {
    path: '/',
    label: () => t('nav.stats'),
    title: () => t('nav.stats'),
    permission: 'platform:tenants:read',
  },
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
    path: '/anamnesis-template',
    label: () => t('nav.anamnesisTemplate'),
    title: () => t('nav.anamnesisTemplate'),
    permission: 'platform:anamnesis-template:manage',
  },
  {
    path: '/audit',
    label: () => t('nav.audit'),
    title: () => t('admin.auditTitle'),
    permission: 'platform:audit:read',
  },
  {
    path: '/jobs',
    label: () => t('adminConsole.jobsNav'),
    title: () => t('adminConsole.jobsTitle'),
    permission: 'platform:jobs:read',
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

/** `adminRoutes` serves every path of `ADMIN_SECTIONS`, and `/` (the platform stats). */
export const ADMIN_FEATURES: RouteFactory[] = [adminRoutes];

export function createAdminRouter(container: Container, features: RouteFactory[] = ADMIN_FEATURES) {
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

  const featureRoutes = features.flatMap((feature) => feature(() => rootRoute, container));

  const routeTree = rootRoute.addChildren(featureRoutes);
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
