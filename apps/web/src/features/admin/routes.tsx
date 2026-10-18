/**
 * Route tree of the admin console pages (slice `admin-console`). The orchestrator wires it with
 * `createAdminRouter(container, adminRoutes(() => rootRoute, container))` and removes the placeholders.
 */
import { createRoute, redirect, type AnyRoute } from '@tanstack/react-router';
import type { Permission } from '@personallife/authz';
import { t } from '../../i18n/index.ts';
import { requirePermission } from '../../routes/guards.ts';
import type { Container } from '../../services/container.ts';
import { AuditPage } from './AuditPage.tsx';
import { ConfigPage } from './ConfigPage.tsx';
import { JobsPage } from './JobsPage.tsx';
import { LibraryPage } from './LibraryPage.tsx';
import { StatsPage } from './StatsPage.tsx';
import { TemplatePage } from './TemplatePage.tsx';
import { TenantsPage } from './TenantsPage.tsx';
import { UsersPage } from './UsersPage.tsx';

export interface AdminPage {
  path: string;
  permission: Permission;
  component: () => React.JSX.Element;
}

export const ADMIN_PAGES: AdminPage[] = [
  { path: '/', permission: 'platform:tenants:read', component: StatsPage },
  { path: '/tenants', permission: 'platform:tenants:read', component: TenantsPage },
  { path: '/users', permission: 'platform:users:manage', component: UsersPage },
  { path: '/library', permission: 'platform:exercise-library:manage', component: LibraryPage },
  {
    path: '/anamnesis-template',
    permission: 'platform:anamnesis-template:manage',
    component: TemplatePage,
  },
  { path: '/audit', permission: 'platform:audit:read', component: AuditPage },
  { path: '/config', permission: 'platform:config:manage', component: ConfigPage },
  // Patch 2 (section 16.3): the pg-boss panel, only for PLATFORM_ADMIN.
  { path: '/jobs', permission: 'platform:jobs:read', component: JobsPage },
];

/** Home of a user without the permission of the requested page: the first page the user can open. */
export function adminHome(can: (p: Permission) => boolean): string {
  return ADMIN_PAGES.find((page) => can(page.permission))?.path ?? '/';
}

export function adminRoutes(parent: () => AnyRoute, container: Container): AnyRoute[] {
  const auth = container.authStore;
  return ADMIN_PAGES.map((page) =>
    createRoute({
      getParentRoute: parent,
      path: page.path,
      beforeLoad: () => {
        const state = auth.getState();
        const result = requirePermission(state, page.path, page.permission, '/');
        if (!result.allow) {
          if (result.reason === 'forbidden') {
            container.uiStore.getState().pushToast(t('common.forbidden'), 'warning');
            const home = adminHome(state.can);
            if (home !== page.path) throw redirect({ to: home });
          } else {
            window.location.assign(result.redirectTo);
            throw new Error('redirect');
          }
        }
      },
      component: page.component,
    }),
  );
}
