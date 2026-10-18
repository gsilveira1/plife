/**
 * Route tree of the trainer area (`/app`). Browser history with the `/app` basepath.
 * Each feature exports a route factory; `TRAINER_FEATURES` mounts them under the root route.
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
import { anamnesisRoutes } from '../features/anamnesis/routes.tsx';
import { assessmentsRoutes } from '../features/assessments/routes.tsx';
import { clientsRoutes } from '../features/clients/routes.tsx';
import { exercisesRoutes } from '../features/exercises/routes.tsx';
import { platformPlansRoutes } from '../features/platform-plans/routes.tsx';
import { servicePlansRoutes } from '../features/service-plans/routes.tsx';
import { sheetsRoutes } from '../features/sheets/routes.tsx';
import { trainingRoutes } from '../features/training/routes.tsx';
import { t } from '../i18n/index.ts';
import type { Container } from '../services/container.ts';
import { Placeholder } from '../features/shell/Placeholder.tsx';
import { Shell } from '../features/shell/Shell.tsx';
import { requireAuth } from './guards.ts';

export const TRAINER_BASE = '/app';

interface Section {
  path: string;
  label: () => string;
  title: () => string;
  permission?: Permission;
}

/** Builds the routes of one feature under the root route of an island. */
export type RouteFactory = (parent: () => AnyRoute, container: Container) => AnyRoute[];

export const TRAINER_FEATURES: RouteFactory[] = [
  trainingRoutes,
  clientsRoutes,
  sheetsRoutes,
  exercisesRoutes,
  anamnesisRoutes,
  assessmentsRoutes,
  servicePlansRoutes,
  platformPlansRoutes,
];

/** Navigation entries. A feature route serves each path, except the placeholder `/account`. */
export const TRAINER_SECTIONS: Section[] = [
  {
    path: '/dashboard',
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
    path: '/service-plans',
    label: () => t('servicePlans.nav'),
    title: () => t('servicePlans.title'),
    permission: 'service-plan:read',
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
  {
    path: '/anamnesis-templates',
    label: () => t('nav.anamnesisTemplates'),
    title: () => t('nav.anamnesisTemplates'),
    permission: 'anamnesis-template:read',
  },
  {
    path: '/account/plans',
    label: () => t('platformPlans.navLabel'),
    title: () => t('platformPlans.title'),
    permission: 'tenant:read',
  },
  { path: '/account', label: () => t('nav.account'), title: () => t('trainer.accountTitle') },
];

export function trainerNavItems(can: (p: Permission) => boolean): NavItem[] {
  return TRAINER_SECTIONS.filter((s) => !s.permission || can(s.permission)).map((s) => ({
    to: s.path,
    label: s.label(),
  }));
}

const ACCOUNT_PATH = '/account';

/** Home of the trainer area: the first section that the user can open. */
export function trainerHome(can: (p: Permission) => boolean): string {
  return TRAINER_SECTIONS.find((s) => !s.permission || can(s.permission))?.path ?? ACCOUNT_PATH;
}

export function createTrainerRouter(
  container: Container,
  features: RouteFactory[] = TRAINER_FEATURES,
) {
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

  // The feature guards send a forbidden route to `/`. Thus `/` must not have a permission of its own.
  const indexRoute = createRoute({
    getParentRoute: () => rootRoute,
    path: '/',
    beforeLoad: () => {
      throw redirect({ to: trainerHome(auth.getState().can) });
    },
  });

  const accountSection = TRAINER_SECTIONS.find((s) => s.path === ACCOUNT_PATH);
  const accountRoute = createRoute({
    getParentRoute: () => rootRoute,
    path: ACCOUNT_PATH,
    component: () => <Placeholder title={accountSection?.title() ?? ''} />,
  });

  const featureRoutes = features.flatMap((feature) => feature(() => rootRoute, container));

  const routeTree = rootRoute.addChildren([indexRoute, accountRoute, ...featureRoutes]);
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
