/**
 * Route tree of the trainer area (`/app`). Browser history with the `/app` basepath.
 * Wave 2 agents export their own route trees; the orchestrator adds them here.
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
import { requireAuth, requirePermission } from './guards.ts';

export const TRAINER_BASE = '/app';

interface Section {
  path: string;
  label: () => string;
  title: () => string;
  permission?: Permission;
}

export const TRAINER_SECTIONS: Section[] = [
  {
    path: '/',
    label: () => t('nav.dashboard'),
    title: () => t('trainer.dashboardTitle'),
    permission: 'training-log:read',
  },
  {
    path: '/clients',
    label: () => t('nav.clients'),
    title: () => t('trainer.clientsTitle'),
    permission: 'client:read:own',
  },
  {
    path: '/sheets',
    label: () => t('nav.sheets'),
    title: () => t('trainer.sheetsTitle'),
    permission: 'sheet:read',
  },
  {
    path: '/exercises',
    label: () => t('nav.exercises'),
    title: () => t('trainer.exercisesTitle'),
    permission: 'exercise:read',
  },
  { path: '/account', label: () => t('nav.account'), title: () => t('trainer.accountTitle') },
];

export function trainerNavItems(can: (p: Permission) => boolean): NavItem[] {
  return TRAINER_SECTIONS.filter((s) => !s.permission || can(s.permission)).map((s) => ({
    to: s.path,
    label: s.label(),
  }));
}

export function createTrainerRouter(container: Container, extraRoutes: AnyRoute[] = []) {
  const auth = container.authStore;

  const rootRoute = createRootRoute({
    beforeLoad: ({ location }) => {
      const result = requireAuth(auth.getState(), `${TRAINER_BASE}${location.pathname}`);
      if (!result.allow) {
        window.location.assign(result.redirectTo);
        throw new Error('redirect');
      }
    },
    component: function TrainerRoot() {
      const can = (p: Permission) => auth.getState().can(p);
      return (
        <Shell
          title={t('trainer.shellTitle')}
          items={trainerNavItems(can)}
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

  const sectionRoutes = TRAINER_SECTIONS.map((section) =>
    createRoute({
      getParentRoute: () => rootRoute,
      path: section.path,
      beforeLoad: () => {
        if (!section.permission) return;
        const result = requirePermission(auth.getState(), section.path, section.permission, '/');
        if (!result.allow && result.reason === 'forbidden') {
          container.uiStore.getState().pushToast(t('trainer.noPermission'), 'warning');
          throw redirect({ to: result.redirectTo });
        }
      },
      component: () => <Placeholder title={section.title()} />,
    }),
  );

  const routeTree = rootRoute.addChildren([...sectionRoutes, ...extraRoutes]);
  return createRouter({
    routeTree,
    basepath: TRAINER_BASE,
    history: createBrowserHistory(),
    defaultNotFoundComponent: () => <Placeholder title={t('notFound.title')} />,
    defaultErrorComponent: ({ error }) => {
      container.telemetry.trackError(error, { component: 'router' });
      return <Placeholder title={t('errors.boundaryTitle')} />;
    },
  });
}
