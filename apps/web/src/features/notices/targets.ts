/**
 * The page that a notice opens (step 5 of the notices plan). The paths are relative to the `/app`
 * basepath of the trainer router. `targets.test.ts` compares them with the route constants of the
 * features, so this module does not import the route modules (the admin island also loads the shell).
 *
 * `fallback: true` marks a target that is not the final target of the plan, because the final page
 * does not exist yet:
 * - `CLIENT_REPLIED`, `CLIENT_OPTED_OUT`: the final target is the WhatsApp panel of the client. The
 *   fallback is the client page (`/clients/:id`).
 * - `MESSAGE_FAILED`: the final target is "Mensagens", filtered by "com problema". The fallback is the
 *   WhatsApp settings page (`/account/whatsapp`).
 * - A notice of a client with no client id or no anamnesis id (a removed client): the client list.
 * - A notice of a deleted or anonymized client (`clientName` is null): the client list. The pages of
 *   that client answer 404 (AV-A1).
 * When the final page exists, change only this function and its test.
 */
import type { NoticeDto } from '@personallife/contracts';

export interface NoticeTarget {
  to: string;
  fallback: boolean;
}

const CLIENTS = '/clients';
const WHATSAPP_SETTINGS = '/account/whatsapp';
const PLATFORM_PLANS = '/account/plans';
const CLIENT_LIST: NoticeTarget = { to: CLIENTS, fallback: true };

export function noticeTarget(notice: NoticeDto): NoticeTarget {
  // The API gives no name for a deleted or anonymized client: its ids open no page.
  const removed = notice.clientId !== null && notice.clientName === null;
  const clientId = removed ? null : notice.clientId;
  const anamnesisId = removed ? null : notice.anamnesisId;
  switch (notice.type) {
    case 'ANAMNESIS_SUBMITTED':
    case 'MEDICAL_CLEARANCE':
      return anamnesisId ? { to: `/anamneses/${anamnesisId}`, fallback: false } : CLIENT_LIST;
    case 'ANAMNESIS_EXPIRED':
      // The anamnesis list of the client has the button that makes a new request.
      return clientId ? { to: `${CLIENTS}/${clientId}/anamneses`, fallback: false } : CLIENT_LIST;
    case 'CLIENT_REPLIED':
    case 'CLIENT_OPTED_OUT':
      return clientId ? { to: `${CLIENTS}/${clientId}`, fallback: true } : CLIENT_LIST;
    case 'MESSAGE_FAILED':
      return { to: WHATSAPP_SETTINGS, fallback: true };
    case 'OWN_NUMBER_DOWN':
      return { to: WHATSAPP_SETTINGS, fallback: false };
    case 'QUOTA_80':
    case 'QUOTA_100':
      return { to: PLATFORM_PLANS, fallback: false };
  }
}
