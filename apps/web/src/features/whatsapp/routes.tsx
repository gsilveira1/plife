/**
 * Route of the BotCenter paid WhatsApp tenant configuration page (`/app/account/whatsapp`).
 */
import { createRoute, redirect, type AnyRoute } from '@tanstack/react-router';
import type { Permission } from '@personallife/authz';
import { t } from '../../i18n/index.ts';
import type { Container } from '../../services/container.ts';
import { requirePermission } from '../../routes/guards.ts';
import { WhatsappSettingsPage } from './WhatsappSettingsPage.tsx';

export const WHATSAPP_SETTINGS_ROUTE = '/account/whatsapp';
export const WHATSAPP_SETTINGS_PERMISSION: Permission = 'tenant:read';

export function whatsappRoutes(parent: () => AnyRoute, container: Container): AnyRoute[] {
  const auth = container.authStore;
  const page = createRoute({
    getParentRoute: parent,
    path: WHATSAPP_SETTINGS_ROUTE,
    beforeLoad: () => {
      const result = requirePermission(
        auth.getState(),
        WHATSAPP_SETTINGS_ROUTE,
        WHATSAPP_SETTINGS_PERMISSION,
        '/',
      );
      if (!result.allow && result.reason === 'forbidden') {
        container.uiStore.getState().pushToast(t('trainer.noPermission'), 'warning');
        throw redirect({ to: result.redirectTo });
      }
    },
    component: WhatsappSettingsPage,
  });
  return [page];
}
