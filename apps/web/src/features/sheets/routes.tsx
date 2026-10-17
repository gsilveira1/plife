/**
 * Route tree of the sheets. `/sheets` replaces the placeholder section of the trainer router.
 */
import { createRoute, redirect, type AnyRoute } from '@tanstack/react-router';
import { t } from '../../i18n/index.ts';
import type { Container } from '../../services/container.ts';
import { requirePermission } from '../../routes/guards.ts';
import { ClientSheetsPage } from './ClientSheetsPage.tsx';
import { EditSheetPage } from './EditSheetPage.tsx';
import { NewSheetPage } from './NewSheetPage.tsx';
import { SheetsPage } from './SheetsPage.tsx';
import { SheetViewPage } from './SheetViewPage.tsx';

export function sheetsRoutes(parent: () => AnyRoute, container: Container): AnyRoute[] {
  const auth = container.authStore;
  const guard = (path: string) => () => {
    const result = requirePermission(auth.getState(), path, 'sheet:read', '/');
    if (!result.allow && result.reason === 'forbidden') {
      container.uiStore.getState().pushToast(t('trainer.noPermission'), 'warning');
      throw redirect({ to: result.redirectTo });
    }
  };
  const list = createRoute({
    getParentRoute: parent,
    path: '/sheets',
    beforeLoad: guard('/sheets'),
    component: SheetsPage,
  });
  const create = createRoute({
    getParentRoute: parent,
    path: '/sheets/new',
    validateSearch: (search: Record<string, unknown>): { clientId?: string } =>
      typeof search['clientId'] === 'string' ? { clientId: search['clientId'] } : {},
    beforeLoad: guard('/sheets/new'),
    component: function NewSheetRoute() {
      const { clientId } = create.useSearch();
      return <NewSheetPage clientId={clientId} />;
    },
  });
  const view = createRoute({
    getParentRoute: parent,
    path: '/sheets/$sheetId',
    beforeLoad: guard('/sheets'),
    component: function SheetViewRoute() {
      const { sheetId } = view.useParams();
      return <SheetViewPage sheetId={sheetId} />;
    },
  });
  const edit = createRoute({
    getParentRoute: parent,
    path: '/sheets/$sheetId/edit',
    beforeLoad: guard('/sheets'),
    component: function EditSheetRoute() {
      const { sheetId } = edit.useParams();
      return <EditSheetPage sheetId={sheetId} />;
    },
  });
  const ofClient = createRoute({
    getParentRoute: parent,
    path: '/clients/$clientId/sheets',
    beforeLoad: guard('/sheets'),
    component: function ClientSheetsRoute() {
      const { clientId } = ofClient.useParams();
      return <ClientSheetsPage clientId={clientId} />;
    },
  });
  return [list, create, view, edit, ofClient];
}
