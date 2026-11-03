import { Injectable } from '@nestjs/common';
import type {
  ClientPaymentStatus,
  ClientStatus,
  WhatsappBlockReason,
} from '@personallife/contracts';

/** The fields of a client the WhatsApp eligibility decision depends on. */
export interface PortfolioClient {
  id: string;
  status: ClientStatus;
  paymentStatus: ClientPaymentStatus;
}

export type EligibilityDecision =
  { eligible: true } | { eligible: false; reason: WhatsappBlockReason };

/**
 * The single WhatsApp recipient policy (tenant sends and BotCenter bot contacts). Pure: it receives
 * every non-deleted client of the tenant that owns the recipient phone and decides.
 *
 * - no matching client → `NOT_IN_PORTFOLIO`;
 * - any matching client not `ACTIVE` → `CLIENT_INACTIVE`;
 * - any matching client `OVERDUE` → `CLIENT_OVERDUE`.
 *
 * Precedence when several apply: `NOT_IN_PORTFOLIO` > `CLIENT_INACTIVE` > `CLIENT_OVERDUE`. A phone shared
 * by several clients (e.g. a parent with two children) is eligible only when all of them are eligible.
 */
@Injectable()
export class ClientEligibilityPolicy {
  evaluate(matchingClients: readonly PortfolioClient[]): EligibilityDecision {
    if (matchingClients.length === 0) return { eligible: false, reason: 'NOT_IN_PORTFOLIO' };
    if (matchingClients.some((c) => c.status !== 'ACTIVE')) {
      return { eligible: false, reason: 'CLIENT_INACTIVE' };
    }
    if (matchingClients.some((c) => c.paymentStatus === 'OVERDUE')) {
      return { eligible: false, reason: 'CLIENT_OVERDUE' };
    }
    return { eligible: true };
  }
}
