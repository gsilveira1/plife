/**
 * Route tree of the admin console (`/admin`). Requires a platform membership (RN05).
 */
import {
  createBrowserHistory,
  createRootRoute,
  createRoute,
  createRouter,
} from '@tanstack/react-router';
import type { Permission } from '@personallife/authz';
import type { NavItem } from '../components/NavBar.tsx';
import { t } from '../i18n/index.ts';
import type { Container } from '../services/container.ts';
import { Placeholder } from '../features/shell/Placeholder.tsx';
import { SectionLinksPage } from '../features/shell/SectionLinksPage.tsx';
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
  /** P2-W1: `side` keeps the section out of the phone bar. The "Mais" page links to it. */
  only?: 'side';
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
    only: 'side',
  },
  {
    path: '/audit',
    label: () => t('nav.audit'),
    title: () => t('admin.auditTitle'),
    permission: 'platform:audit:read',
    only: 'side',
  },
  {
    path: '/jobs',
    label: () => t('adminConsole.jobsNav'),
    title: () => t('adminConsole.jobsTitle'),
    permission: 'platform:jobs:read',
    only: 'side',
  },
  {
    path: '/config',
    label: () => t('nav.config'),
    title: () => t('admin.configTitle'),
    permission: 'platform:config:manage',
    only: 'side',
  },
];

/**
 * P2-W1: the "Mais" page of the phone bar. Eight sections do not fit a phone (the layout check showed
 * "Auditoria", "Jobs", and "Configuração" off the screen at 360 px), so the phone bar shows the first four
 * sections and "Mais". The side bar (md and wider) shows all the sections and no "Mais".
 */
export const ADMIN_MORE_PATH = '/more';

function allowedSections(can: (p: Permission) => boolean): Section[] {
  return ADMIN_SECTIONS.filter((s) => can(s.permission));
}

/** The links of the "Mais" page: the allowed sections that are not in the phone bar. */
export function adminMoreLinks(can: (p: Permission) => boolean): NavItem[] {
  return allowedSections(can)
    .filter((s) => s.only === 'side')
    .map((s) => ({ to: s.path, label: s.label() }));
}

export function adminNavItems(can: (p: Permission) => boolean): NavItem[] {
  const items: NavItem[] = allowedSections(can).map((s) => ({
    to: s.path,
    label: s.label(),
    ...(s.only ? { only: s.only } : {}),
  }));
  if (adminMoreLinks(can).length === 0) return items;
  return [...items, { to: ADMIN_MORE_PATH, label: t('nav.more'), only: 'bottom' }];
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

  const moreRoute = createRoute({
    getParentRoute: () => rootRoute,
    path: ADMIN_MORE_PATH,
    component: function AdminMorePage() {
      return (
        <SectionLinksPage
          title={t('nav.moreTitle')}
          links={adminMoreLinks((p) => auth.getState().can(p))}
        />
      );
    },
  });

  const featureRoutes = features.flatMap((feature) => feature(() => rootRoute, container));

  const routeTree = rootRoute.addChildren([moreRoute, ...featureRoutes]);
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
