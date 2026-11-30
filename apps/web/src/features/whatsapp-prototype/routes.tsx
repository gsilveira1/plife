/** PROTOTYPE route: `/app/account/whatsapp-prototype` (dev builds only, see `TRAINER_FEATURES`). */
import { createRoute, type AnyRoute } from '@tanstack/react-router';
import { WhatsappPrototypePage } from './WhatsappPrototypePage.tsx';

export const WHATSAPP_PROTOTYPE_PATH = '/account/whatsapp-prototype';

export function whatsappPrototypeRoutes(parent: () => AnyRoute): AnyRoute[] {
  return [createRoute({ getParentRoute: parent, path: WHATSAPP_PROTOTYPE_PATH, component: WhatsappPrototypePage })];
}
