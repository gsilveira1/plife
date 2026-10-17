/**
 * Route tree of the clients slice. The orchestrator wires it into the trainer router:
 * `createTrainerRouter(container, [...clientsRoutes(() => rootRoute, container)])`.
 * The `/clients` route replaces the placeholder section of the same path.
 */
import { createRoute, redirect, useNavigate, type AnyRoute } from '@tanstack/react-router';
import { t } from '../../i18n/index.ts';
import { requirePermission } from '../../routes/guards.ts';
import type { Container } from '../../services/container.ts';
import { ClientDetailPage } from './ClientDetailPage.tsx';
import { ClientEditPage } from './ClientEditPage.tsx';
import { ClientNewPage } from './ClientNewPage.tsx';
import { ClientsListPage } from './ClientsListPage.tsx';
import type { ClientsNav } from './nav.ts';

export const CLIENTS_PATH = '/clients';

/** Builds the navigation port from the router. Hrefs include the `/app` basepath for the anchors. */
export function useClientsNav(basepath = '/app'): ClientsNav {
  const navigate = useNavigate();
  return {
    listHref: `${basepath}/clients`,
    newHref: `${basepath}/clients/new`,
    detailHref: (id) => `${basepath}/clients/${id}`,
    editHref: (id) => `${basepath}/clients/${id}/edit`,
    sectionHref: (id, section) => `${basepath}/clients/${id}/${section}`,
    toList: () => void navigate({ to: '/clients' }),
    toNew: () => void navigate({ to: '/clients/new' }),
    toDetail: (id) => void navigate({ to: '/clients/$clientId', params: { clientId: id } }),
    toEdit: (id) => void navigate({ to: '/clients/$clientId/edit', params: { clientId: id } }),
    toSection: (id, section) => void navigate({ to: `/clients/${id}/${section}` }),
  };
}

export function clientsRoutes(parent: () => AnyRoute, container: Container): AnyRoute[] {
  const auth = container.authStore;
  const guard = (permission: 'client:read:own' | 'client:write') => () => {
    const result = requirePermission(auth.getState(), CLIENTS_PATH, permission, '/');
    if (!result.allow && result.reason === 'forbidden') {
      container.uiStore.getState().pushToast(t('trainer.noPermission'), 'warning');
      throw redirect({ to: result.redirectTo });
    }
  };

  const list = createRoute({
    getParentRoute: parent,
    path: CLIENTS_PATH,
    beforeLoad: guard('client:read:own'),
    component: function ClientsListRoute() {
      return <ClientsListPage container={container} nav={useClientsNav()} />;
    },
  });
  const create = createRoute({
    getParentRoute: parent,
    path: `${CLIENTS_PATH}/new`,
    beforeLoad: guard('client:write'),
    component: function ClientNewRoute() {
      return <ClientNewPage container={container} nav={useClientsNav()} />;
    },
  });
  const detail = createRoute({
    getParentRoute: parent,
    path: `${CLIENTS_PATH}/$clientId`,
    beforeLoad: guard('client:read:own'),
    component: function ClientDetailRoute() {
      const { clientId } = detail.useParams();
      return <ClientDetailPage container={container} nav={useClientsNav()} clientId={clientId} />;
    },
  });
  const edit = createRoute({
    getParentRoute: parent,
    path: `${CLIENTS_PATH}/$clientId/edit`,
    beforeLoad: guard('client:write'),
    component: function ClientEditRoute() {
      const { clientId } = edit.useParams();
      return <ClientEditPage container={container} nav={useClientsNav()} clientId={clientId} />;
    },
  });
  return [list, create, detail, edit];
}
