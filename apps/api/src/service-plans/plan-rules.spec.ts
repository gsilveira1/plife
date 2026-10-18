import { describe, expect, it } from 'vitest';
import { ValidationError } from '../common/errors/domain-error';
import { endDateOf, planAssignment, todayIn } from './plan-rules';
import type { CurrentPeriod } from './plan-rules';

const PLAN = { id: 'plan-a', priceCents: 30_000, period: 'MONTHLY' as const };
const CURRENT: CurrentPeriod = {
  planId: 'plan-a',
  priceCents: 30_000,
  period: 'MONTHLY',
  startsOn: '2026-09-01',
};

describe('todayIn (RN47)', () => {
  it('uses America/Sao_Paulo by default: 01:30 UTC is still the day before', () => {
    expect(todayIn(new Date('2026-10-18T01:30:00.000Z'))).toBe('2026-10-17');
    expect(todayIn(new Date('2026-10-18T03:00:00.000Z'))).toBe('2026-10-18');
  });

  it('accepts another time zone', () => {
    expect(todayIn(new Date('2026-10-18T01:30:00.000Z'), 'UTC')).toBe('2026-10-18');
  });

  it('pads the month and the day', () => {
    expect(todayIn(new Date('2026-01-05T15:00:00.000Z'))).toBe('2026-01-05');
  });
});

describe('planAssignment (RN45)', () => {
  it('starts the first plan without an end of a current plan', () => {
    expect(planAssignment(null, PLAN, '2026-10-18')).toEqual({
      kind: 'start',
      startsOn: '2026-10-18',
      endCurrentOn: null,
    });
  });

  it('ends the current plan on the start of the new plan', () => {
    const next = { id: 'plan-b', priceCents: 50_000, period: 'QUARTERLY' as const };
    expect(planAssignment(CURRENT, next, '2026-10-18')).toEqual({
      kind: 'start',
      startsOn: '2026-10-18',
      endCurrentOn: '2026-10-18',
    });
  });

  it('accepts a start on the same day as the current start (a correction)', () => {
    const next = { ...PLAN, id: 'plan-b' };
    expect(planAssignment(CURRENT, next, '2026-09-01')).toMatchObject({ kind: 'start' });
  });

  it('refuses a start before the start of the current plan with a field error', () => {
    const next = { ...PLAN, id: 'plan-b' };
    let caught: unknown;
    try {
      planAssignment(CURRENT, next, '2026-08-31');
    } catch (error) {
      caught = error;
    }
    expect(caught).toBeInstanceOf(ValidationError);
    expect((caught as ValidationError).code).toBe('VALIDATION_FAILED');
    expect((caught as ValidationError).extensions['errors']).toEqual([
      expect.objectContaining({ path: 'startsOn' }),
    ]);
  });

  it('changes nothing for the same plan with the same price and period', () => {
    expect(planAssignment(CURRENT, PLAN, '2026-10-18')).toEqual({ kind: 'unchanged' });
    // The rule does not look at the date: an old date is not an error for an unchanged plan.
    expect(planAssignment(CURRENT, PLAN, '2026-01-01')).toEqual({ kind: 'unchanged' });
  });

  it('starts a new period for the same plan after a price or a period change', () => {
    expect(planAssignment(CURRENT, { ...PLAN, priceCents: 35_000 }, '2026-10-18')).toMatchObject({
      kind: 'start',
      endCurrentOn: '2026-10-18',
    });
    expect(planAssignment(CURRENT, { ...PLAN, period: 'YEARLY' }, '2026-10-18')).toMatchObject({
      kind: 'start',
    });
  });
});

describe('endDateOf', () => {
  it('ends a running plan today', () => {
    expect(endDateOf({ startsOn: '2026-09-01' }, '2026-10-18')).toBe('2026-10-18');
  });

  it('ends a plan that starts today on today', () => {
    expect(endDateOf({ startsOn: '2026-10-18' }, '2026-10-18')).toBe('2026-10-18');
  });

  it('ends a scheduled plan on its start date, never before it', () => {
    expect(endDateOf({ startsOn: '2026-11-01' }, '2026-10-18')).toBe('2026-11-01');
  });
});
