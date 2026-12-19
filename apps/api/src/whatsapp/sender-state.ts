import type { WhatsappInstanceStatus } from '@personallife/contracts';
import { maskPhone } from './phone';

/** WhatsApp sends 403 when it refuses the session. It can be a block of the number, but it is not proof. */
const FORBIDDEN_REASON = 403;

/**
 * The Evolution API connects again without a limit after a network failure. After this time the trainer can
 * pair again (research of issue #19).
 */
export const RECONNECT_GRACE_MS = 10 * 60 * 1000;

export interface SenderState {
  status: WhatsappInstanceStatus;
  phoneMasked: string | null;
  lastStatusReason: number | null;
  connectedAt: Date | null;
  disconnectedAt: Date | null;
}

export type ConnectionChange =
  | { state: 'open'; phone: string | null }
  | { state: 'connecting' }
  /** A final close. The server deleted the session, so the trainer must pair again. */
  | { state: 'close'; reason: number | null };

/**
 * The next state of the number of a tenant. Pure, and the same for a webhook and for a live read. It returns
 * only the fields of the state: `current` can be a full row, and its old `updatedAt` must not go back.
 */
export function nextSenderState(
  current: SenderState,
  change: ConnectionChange,
  now: Date,
): SenderState {
  switch (change.state) {
    case 'open':
      return {
        status: 'connected',
        phoneMasked: change.phone ? maskPhone(change.phone) : current.phoneMasked,
        lastStatusReason: null,
        connectedAt: current.connectedAt ?? now,
        disconnectedAt: null,
      };
    case 'connecting':
      return {
        status: 'connecting',
        phoneMasked: current.phoneMasked,
        lastStatusReason: current.lastStatusReason,
        connectedAt: current.connectedAt,
        // Each new attempt sends `connecting`. Only the first one starts the grace time.
        disconnectedAt: current.connectedAt ? (current.disconnectedAt ?? now) : null,
      };
    case 'close':
      return {
        phoneMasked: current.phoneMasked,
        status: change.reason === FORBIDDEN_REASON ? 'banned' : 'disconnected',
        lastStatusReason: change.reason,
        connectedAt: null,
        disconnectedAt: current.disconnectedAt ?? now,
      };
  }
}

/** True while the server connects a paired number again by itself. A new pairing would end the session. */
export function isReconnecting(state: SenderState, now: Date): boolean {
  return (
    state.connectedAt !== null &&
    (state.disconnectedAt === null ||
      now.getTime() - state.disconnectedAt.getTime() < RECONNECT_GRACE_MS)
  );
}
