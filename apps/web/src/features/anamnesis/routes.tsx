/**
 * Route tree of the anamnesis slice inside the trainer area. The orchestrator passes the result to
 * `createTrainerRouter(container, extraRoutes)`. The client detail page links to `anamnesesPath(clientId)`.
 */
import { createRoute, redirect, useParams, type AnyRoute } from '@tanstack/react-router';
import type { Permission } from '@personallife/authz';
import { t } from '../../i18n/index.ts';
import { requirePermission } from '../../routes/guards.ts';
import type { Container } from '../../services/container.ts';
import { AnamnesesListPage } from './trainer/AnamnesesListPage.tsx';
import { AnamnesisDetailPage } from './trainer/AnamnesisDetailPage.tsx';
import { TemplateEditorPage } from './trainer/TemplateEditorPage.tsx';
import { TemplatesPage } from './trainer/TemplatesPage.tsx';

export const ANAMNESIS_ROUTE_PATHS = {
  list: '/clients/$clientId/anamneses',
  detail: '/anamneses/$anamnesisId',
  templates: '/anamnesis-templates',
  templateEdit: '/anamnesis-templates/$id/edit',
} as const;

export function anamnesisRoutes(parent: () => AnyRoute, container: Container): AnyRoute[] {
  const guard = (path: string, permission: Permission) => () => {
    const result = requirePermission(container.authStore.getState(), path, permission, '/');
    if (!result.allow && result.reason === 'forbidden') {
      container.uiStore.getState().pushToast(t('trainer.noPermission'), 'warning');
      throw redirect({ to: result.redirectTo });
    }
  };

  const list = createRoute({
    getParentRoute: parent,
    path: ANAMNESIS_ROUTE_PATHS.list,
    beforeLoad: guard(ANAMNESIS_ROUTE_PATHS.list, 'anamnesis:read'),
    component: function AnamnesesListRoute() {
      const { clientId } = useParams({ strict: false }) as { clientId: string };
      return <AnamnesesListPage container={container} clientId={clientId} />;
    },
  });
  const detail = createRoute({
    getParentRoute: parent,
    path: ANAMNESIS_ROUTE_PATHS.detail,
    beforeLoad: guard(ANAMNESIS_ROUTE_PATHS.detail, 'anamnesis:read'),
    component: function AnamnesisDetailRoute() {
      const { anamnesisId } = useParams({ strict: false }) as { anamnesisId: string };
      return <AnamnesisDetailPage container={container} anamnesisId={anamnesisId} />;
    },
  });
  const templates = createRoute({
    getParentRoute: parent,
    path: ANAMNESIS_ROUTE_PATHS.templates,
    beforeLoad: guard(ANAMNESIS_ROUTE_PATHS.templates, 'anamnesis-template:read'),
    component: () => <TemplatesPage container={container} />,
  });
  const templateEdit = createRoute({
    getParentRoute: parent,
    path: ANAMNESIS_ROUTE_PATHS.templateEdit,
    beforeLoad: guard(ANAMNESIS_ROUTE_PATHS.templateEdit, 'anamnesis-template:manage'),
    component: function TemplateEditorRoute() {
      const { id } = useParams({ strict: false }) as { id: string };
      return <TemplateEditorPage container={container} templateId={id} />;
    },
  });
  return [list, detail, templates, templateEdit];
}
