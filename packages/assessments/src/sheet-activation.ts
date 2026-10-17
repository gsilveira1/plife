import type { SheetStatus } from '@personallife/contracts';
import { DomainError } from './errors.js';

export interface SheetRef {
  id: string;
  clientId: string;
  status: SheetStatus;
}

export interface SheetTransition {
  sheetId: string;
  from: SheetStatus;
  to: SheetStatus;
}

export interface SheetActivationPlan {
  /** Apply the transitions in this order, in one transaction (RN09). */
  transitions: SheetTransition[];
}

/**
 * RN08, RN09, RN11: plan the activation of `candidate`.
 * - A DRAFT becomes ACTIVE.
 * - The current ACTIVE sheet of the client becomes ARCHIVED in the same operation.
 * - An ARCHIVED sheet is read only and cannot become ACTIVE.
 * Throws a `DomainError` when the rule refuses the activation.
 */
export function sheetActivationPlan(
  currentActive: SheetRef | null,
  candidate: SheetRef,
): SheetActivationPlan {
  if (candidate.status === 'ARCHIVED') {
    throw new DomainError(
      'SHEET_READ_ONLY',
      `sheet ${candidate.id} is archived and cannot be activated`,
    );
  }
  if (candidate.status === 'ACTIVE') {
    throw new DomainError('CONFLICT', `sheet ${candidate.id} is already active`);
  }
  const transitions: SheetTransition[] = [];
  if (currentActive !== null) {
    if (currentActive.status !== 'ACTIVE') {
      throw new DomainError(
        'CONFLICT',
        `sheet ${currentActive.id} is ${currentActive.status}, not ACTIVE`,
      );
    }
    if (currentActive.clientId !== candidate.clientId) {
      throw new DomainError('FORBIDDEN', `sheet ${candidate.id} belongs to a different client`);
    }
    transitions.push({ sheetId: currentActive.id, from: 'ACTIVE', to: 'ARCHIVED' });
  }
  transitions.push({ sheetId: candidate.id, from: 'DRAFT', to: 'ACTIVE' });
  return { transitions };
}
