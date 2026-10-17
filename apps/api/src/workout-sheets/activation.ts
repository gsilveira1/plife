import { sheetActivationPlan, DomainError as RuleError } from '@personallife/assessments';
import type { SheetActivationPlan, SheetRef } from '@personallife/assessments';
import type { SheetStatus } from '@personallife/contracts';
import {
  ConflictError,
  DomainError,
  ForbiddenError,
  ValidationError,
} from '../common/errors/domain-error';

export interface ActivationCandidate extends SheetRef {
  /** Number of items of each workout, in order. */
  workoutSizes: number[];
}

/**
 * Activation rule of the API (RN08, RN09, RN11): a sheet needs at least one workout and every workout needs
 * at least one item (400), then `sheetActivationPlan` of the shared domain package decides the transitions.
 * A rule error of the package becomes the matching API error (409 or 403).
 */
export function planActivation(
  currentActive: SheetRef | null,
  candidate: ActivationCandidate,
): SheetActivationPlan {
  if (candidate.status === 'DRAFT') {
    if (candidate.workoutSizes.length === 0)
      throw new ValidationError('A sheet needs at least one workout before activation', [
        { path: 'workouts', message: 'Add at least one workout' },
      ]);
    const empty = candidate.workoutSizes.findIndex((size) => size === 0);
    if (empty >= 0)
      throw new ValidationError('Every workout needs at least one exercise before activation', [
        { path: `workouts[${empty}].items`, message: 'Add at least one exercise' },
      ]);
  }
  try {
    return sheetActivationPlan(currentActive, candidate);
  } catch (error) {
    throw toApiError(error);
  }
}

/** Maps a `DomainError` of `@personallife/assessments` (code only) to an API error with a status. */
export function toApiError(error: unknown): Error {
  if (!(error instanceof RuleError))
    return error instanceof Error ? error : new Error(String(error));
  switch (error.code) {
    case 'FORBIDDEN':
      return new ForbiddenError(error.message);
    case 'SHEET_READ_ONLY':
      return new ConflictError(error.message, 'SHEET_READ_ONLY');
    case 'CONFLICT':
      return new ConflictError(error.message);
    default:
      return new DomainError(error.code, 409, error.message);
  }
}

/** Status after a transition, for the audit reason text. */
export function describeTransition(from: SheetStatus, to: SheetStatus): string {
  return `${from}->${to}`;
}
