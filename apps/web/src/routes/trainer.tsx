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
import { whatsappPrototypeRoutes } from '../features/whatsapp-prototype/routes.tsx';
import { t } from '../i18n/index.ts';
import type { Container } from '../services/container.ts';
import { EmptyState } from '../components/EmptyState.tsx';
import { Placeholder } from '../features/shell/Placeholder.tsx';
import { SectionLinksPage } from '../features/shell/SectionLinksPage.tsx';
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
  // PROTOTYPE (plife #11): dev only.
  ...(import.meta.env.DEV ? [whatsappPrototypeRoutes] : []),
];

/** Navigation entries. A feature route serves each path, except the "Conta" page (`/account`). */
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
  { path: '/account', label: () => t('nav.account'), title: () => t('trainer.accountTitle') },
];

/**
 * P2-W1 (HITL decision): the sections that the "Conta" page links to. They are not in the navigation,
 * because a phone bar has room for six items only (the layout check at 360 px showed seven items off the
 * screen). A feature route serves each path.
 */
export const ACCOUNT_LINKS: Section[] = [
  {
    path: '/anamnesis-templates',
    label: () => t('nav.anamnesisTemplates'),
    title: () => t('nav.anamnesisTemplates'),
    permission: 'anamnesis-template:read',
  },
  {
    path: '/account/plans',
    label: () => t('platformPlans.title'),
    title: () => t('platformPlans.title'),
    permission: 'tenant:read',
  },
  // PROTOTYPE (plife #11): dev only.
  ...(import.meta.env.DEV
    ? [{ path: '/account/whatsapp-prototype', label: () => 'WhatsApp (protótipo)', title: () => 'WhatsApp (protótipo)' }]
    : []),
];

function allowedItems(sections: Section[], can: (p: Permission) => boolean): NavItem[] {
  return sections
    .filter((s) => !s.permission || can(s.permission))
    .map((s) => ({ to: s.path, label: s.label() }));
}

export function trainerNavItems(can: (p: Permission) => boolean): NavItem[] {
  return allowedItems(TRAINER_SECTIONS, can);
}

export function accountLinks(can: (p: Permission) => boolean): NavItem[] {
  return allowedItems(ACCOUNT_LINKS, can);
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

  const accountRoute = createRoute({
    getParentRoute: () => rootRoute,
    path: ACCOUNT_PATH,
    component: function AccountPage() {
      return (
        <SectionLinksPage
          title={t('trainer.accountTitle')}
          links={accountLinks((p) => auth.getState().can(p))}
        >
          <EmptyState title={t('common.comingSoon')} body={t('common.comingSoonBody')} />
        </SectionLinksPage>
      );
    },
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
