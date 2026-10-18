import { CLIENT_SERVICE_PLAN_TIME_ZONE } from '@personallife/contracts';
import type { ServicePlanPeriod } from '@personallife/contracts';
import { ValidationError } from '../common/errors/domain-error';

/**
 * Pure rules of the client plans (section 16.1, RN45 to RN47). The service applies them in one transaction.
 * All dates are `YYYY-MM-DD` strings, so a string comparison is a date comparison.
 */

const DAY_FORMAT_CACHE = new Map<string, Intl.DateTimeFormat>();

function dayFormat(timeZone: string): Intl.DateTimeFormat {
  let format = DAY_FORMAT_CACHE.get(timeZone);
  if (!format) {
    format = new Intl.DateTimeFormat('en-CA', {
      timeZone,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    });
    DAY_FORMAT_CACHE.set(timeZone, format);
  }
  return format;
}

/** RN47: "today" of `now` in the time zone of the client plans (`America/Sao_Paulo`), as `YYYY-MM-DD`. */
export function todayIn(now: Date, timeZone: string = CLIENT_SERVICE_PLAN_TIME_ZONE): string {
  const parts = dayFormat(timeZone).formatToParts(now);
  const part = (type: Intl.DateTimeFormatPartTypes): string => {
    const value = parts.find((p) => p.type === type)?.value;
    if (!value) throw new Error(`Intl.DateTimeFormat gave no ${type} for ${now.toISOString()}`);
    return value;
  };
  return `${part('year')}-${part('month')}-${part('day')}`;
}

/** The fields of the current plan period that the rules need. */
export interface CurrentPeriod {
  planId: string;
  priceCents: number;
  period: ServicePlanPeriod;
  /** `YYYY-MM-DD`. */
  startsOn: string;
}

/** The fields of the plan that the trainer gives to the client. */
export interface PlanTerms {
  id: string;
  priceCents: number;
  period: ServicePlanPeriod;
}

/** The result of an assignment: no change, or a new period (and the end date of the current period). */
export type AssignmentPlan =
  { kind: 'unchanged' } | { kind: 'start'; startsOn: string; endCurrentOn: string | null };

/**
 * RN45: decides what `PUT /v1/clients/:id/service-plan` does. `today` is `todayIn(now)`.
 * - `startsOn` after today: 400 `VALIDATION_FAILED` (a plan starts today or on a past date; P2-A1).
 * - The same plan with the same price and period as the current copies: no change when `startsOn` is
 *   absent or equal to the current start (the PUT is idempotent). A different `startsOn` gives 400
 *   `VALIDATION_FAILED`, because the request cannot move the start of the current period (P2-A6).
 * - The same plan with a new price or period: a new period with the new copies (a price update).
 * - `startsOn` before the start of the current plan: 400 `VALIDATION_FAILED`.
 * - Otherwise the current plan (if one exists) ends on `startsOn` and the new period starts on `startsOn`.
 */
export function planAssignment(
  current: CurrentPeriod | null,
  plan: PlanTerms,
  startsOn: string | undefined,
  today: string,
): AssignmentPlan {
  if (startsOn !== undefined && startsOn > today) {
    throw new ValidationError('The plan cannot start after today', [
      { path: 'startsOn', message: `The date must be today (${today}) or a past date` },
    ]);
  }
  if (current && sameTerms(current, plan)) {
    if (startsOn === undefined || startsOn === current.startsOn) return { kind: 'unchanged' };
    throw new ValidationError('The client already has this plan with the same price and period', [
      {
        path: 'startsOn',
        message: `The client has this plan since ${current.startsOn}. The start of the same plan cannot change`,
      },
    ]);
  }
  const start = startsOn ?? today;
  if (current && start < current.startsOn) {
    throw new ValidationError('The new plan cannot start before the start of the current plan', [
      {
        path: 'startsOn',
        message: `The date must be on or after ${current.startsOn}, the start of the current plan`,
      },
    ]);
  }
  return { kind: 'start', startsOn: start, endCurrentOn: current ? start : null };
}

function sameTerms(current: CurrentPeriod, plan: PlanTerms): boolean {
  return (
    current.planId === plan.id &&
    current.priceCents === plan.priceCents &&
    current.period === plan.period
  );
}
