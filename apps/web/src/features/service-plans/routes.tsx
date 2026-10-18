/**
 * Route tree of the service plans slice. The orchestrator wires it into the trainer router: add
 * `servicePlansRoutes` to `TRAINER_FEATURES` and a `/service-plans` entry to `TRAINER_SECTIONS`.
 */
import { createRoute, redirect, useNavigate, type AnyRoute } from '@tanstack/react-router';
import { t } from '../../i18n/index.ts';
import { requirePermission } from '../../routes/guards.ts';
import type { Container } from '../../services/container.ts';
import type { ServicePlansNav } from './nav.ts';
import { ServicePlanEditPage } from './ServicePlanEditPage.tsx';
import { ServicePlanNewPage } from './ServicePlanNewPage.tsx';
import { ServicePlansListPage } from './ServicePlansListPage.tsx';

export const SERVICE_PLANS_PATH = '/service-plans';

/** Builds the navigation port from the router. Hrefs include the `/app` basepath for the anchors. */
export function useServicePlansNav(basepath = '/app'): ServicePlansNav {
  const navigate = useNavigate();
  return {
    listHref: `${basepath}${SERVICE_PLANS_PATH}`,
    newHref: `${basepath}${SERVICE_PLANS_PATH}/new`,
    editHref: (id) => `${basepath}${SERVICE_PLANS_PATH}/${id}/edit`,
    toList: () => void navigate({ to: SERVICE_PLANS_PATH }),
    toNew: () => void navigate({ to: `${SERVICE_PLANS_PATH}/new` }),
    toEdit: (id) =>
      void navigate({ to: `${SERVICE_PLANS_PATH}/$planId/edit`, params: { planId: id } }),
  };
}

export function servicePlansRoutes(parent: () => AnyRoute, container: Container): AnyRoute[] {
  const auth = container.authStore;
  const guard = (permission: 'service-plan:read' | 'service-plan:write') => () => {
    const result = requirePermission(auth.getState(), SERVICE_PLANS_PATH, permission, '/');
    if (!result.allow && result.reason === 'forbidden') {
      container.uiStore.getState().pushToast(t('trainer.noPermission'), 'warning');
      throw redirect({ to: result.redirectTo });
    }
  };

  const list = createRoute({
    getParentRoute: parent,
    path: SERVICE_PLANS_PATH,
    beforeLoad: guard('service-plan:read'),
    component: function ServicePlansListRoute() {
      return <ServicePlansListPage container={container} nav={useServicePlansNav()} />;
    },
  });
  const create = createRoute({
    getParentRoute: parent,
    path: `${SERVICE_PLANS_PATH}/new`,
    beforeLoad: guard('service-plan:write'),
    component: function ServicePlanNewRoute() {
      return <ServicePlanNewPage container={container} nav={useServicePlansNav()} />;
    },
  });
  const edit = createRoute({
    getParentRoute: parent,
    path: `${SERVICE_PLANS_PATH}/$planId/edit`,
    beforeLoad: guard('service-plan:write'),
    component: function ServicePlanEditRoute() {
      const { planId } = edit.useParams();
      return (
        <ServicePlanEditPage container={container} nav={useServicePlansNav()} planId={planId} />
      );
    },
  });
  return [list, create, edit];
}
