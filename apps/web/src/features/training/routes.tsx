/**
 * Route tree of the training slice inside the trainer area. The orchestrator passes the result to
 * `createTrainerRouter(container, extraRoutes)`. The section `/` of the trainer area can render
 * `DashboardPage` (or redirect to `TRAINING_ROUTE_PATHS.dashboard`).
 */
import { createRoute, redirect, useParams, type AnyRoute } from '@tanstack/react-router';
import type { Permission } from '@personallife/authz';
import { t } from '../../i18n/index.ts';
import { requirePermission } from '../../routes/guards.ts';
import type { Container } from '../../services/container.ts';
import { ClientSessionsPage } from './ClientSessionsPage.tsx';
import { DashboardPage } from './DashboardPage.tsx';
import { TRAINING_ROUTE_PATHS } from './paths.ts';
import { ProgressPage } from './ProgressPage.tsx';
import { RecordSessionPage } from './RecordSessionPage.tsx';

export { TRAINING_ROUTE_PATHS };
export { DashboardPage };

function useClientId(): string {
  const { clientId } = useParams({ strict: false }) as { clientId: string };
  return clientId;
}

export function trainingRoutes(parent: () => AnyRoute, container: Container): AnyRoute[] {
  const guard = (path: string, permission: Permission) => () => {
    const result = requirePermission(container.authStore.getState(), path, permission, '/');
    if (!result.allow && result.reason === 'forbidden') {
      container.uiStore.getState().pushToast(t('trainer.noPermission'), 'warning');
      throw redirect({ to: result.redirectTo });
    }
  };

  const dashboard = createRoute({
    getParentRoute: parent,
    path: TRAINING_ROUTE_PATHS.dashboard,
    beforeLoad: guard(TRAINING_ROUTE_PATHS.dashboard, 'training-log:read'),
    component: () => <DashboardPage container={container} />,
  });
  const sessions = createRoute({
    getParentRoute: parent,
    path: TRAINING_ROUTE_PATHS.sessions,
    beforeLoad: guard(TRAINING_ROUTE_PATHS.sessions, 'training-log:read'),
    component: function ClientSessionsRoute() {
      return <ClientSessionsPage container={container} clientId={useClientId()} />;
    },
  });
  const record = createRoute({
    getParentRoute: parent,
    path: TRAINING_ROUTE_PATHS.record,
    beforeLoad: guard(TRAINING_ROUTE_PATHS.record, 'training-log:write'),
    component: function RecordSessionRoute() {
      return <RecordSessionPage container={container} clientId={useClientId()} />;
    },
  });
  const progress = createRoute({
    getParentRoute: parent,
    path: TRAINING_ROUTE_PATHS.progress,
    beforeLoad: guard(TRAINING_ROUTE_PATHS.progress, 'training-log:read'),
    component: function ProgressRoute() {
      return <ProgressPage container={container} clientId={useClientId()} />;
    },
  });
  return [dashboard, sessions, record, progress];
}
