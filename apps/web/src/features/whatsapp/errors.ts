import { WhatsappBlockReason } from '@personallife/contracts';
import { tError } from '../../i18n/index.ts';
import { isHttpError } from '../../services/http.ts';

export const WHATSAPP_RECIPIENT_BLOCKED = 'WHATSAPP_RECIPIENT_BLOCKED';

/**
 * Reason of a `422 WHATSAPP_RECIPIENT_BLOCKED`. The API spreads `DomainError.extensions` into the problem
 * document (`problem.reason`); a nested `problem.extensions.reason` is accepted as well.
 */
export function blockedReason(error: unknown): WhatsappBlockReason | null {
  if (!isHttpError(error) || error.code !== WHATSAPP_RECIPIENT_BLOCKED) return null;
  const problem = error.problem as { reason?: unknown; extensions?: { reason?: unknown } };
  const parsed = WhatsappBlockReason.safeParse(problem.reason ?? problem.extensions?.reason);
  return parsed.success ? parsed.data : null;
}

/** True for the 422 that says the recipient is not eligible (portfolio, inactive, overdue). */
export function isRecipientBlocked(error: unknown): boolean {
  return isHttpError(error) && error.code === WHATSAPP_RECIPIENT_BLOCKED;
}

/** Translated message of a failed WhatsApp send: the blocked reason when known, else the error code. */
export function whatsappErrorMessage(error: unknown): string {
  if (!isHttpError(error)) return tError(undefined);
  const reason = blockedReason(error);
  if (reason) return tError(`${WHATSAPP_RECIPIENT_BLOCKED}_${reason}`);
  return tError(error.code);
}
