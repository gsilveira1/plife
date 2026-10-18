/**
 * Route of the platform plan page (RN43), in the account area of the trainer router.
 * The orchestrator adds `platformPlansRoutes` to `TRAINER_FEATURES` and a section to `TRAINER_SECTIONS`.
 */
import { createRoute, redirect, type AnyRoute } from '@tanstack/react-router';
import type { Permission } from '@personallife/authz';
import { t } from '../../i18n/index.ts';
import type { Container } from '../../services/container.ts';
import { requirePermission } from '../../routes/guards.ts';
import { PlatformPlansPage } from './PlatformPlansPage.tsx';

export const PLATFORM_PLANS_ROUTE = '/account/plans';
export const PLATFORM_PLANS_PERMISSION: Permission = 'tenant:read';

export function platformPlansRoutes(parent: () => AnyRoute, container: Container): AnyRoute[] {
  const auth = container.authStore;
  const page = createRoute({
    getParentRoute: parent,
    path: PLATFORM_PLANS_ROUTE,
    beforeLoad: () => {
      const result = requirePermission(
        auth.getState(),
        PLATFORM_PLANS_ROUTE,
        PLATFORM_PLANS_PERMISSION,
        '/',
      );
      if (!result.allow && result.reason === 'forbidden') {
        container.uiStore.getState().pushToast(t('trainer.noPermission'), 'warning');
        throw redirect({ to: result.redirectTo });
      }
    },
    component: PlatformPlansPage,
  });
  return [page];
}
