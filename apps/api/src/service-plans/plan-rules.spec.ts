import { describe, expect, it } from 'vitest';
import { ValidationError } from '../common/errors/domain-error';
import { planAssignment, todayIn } from './plan-rules';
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

const TODAY = '2026-10-18';

function validationErrorOf(run: () => unknown): ValidationError {
  let caught: unknown;
  try {
    run();
  } catch (error) {
    caught = error;
  }
  expect(caught).toBeInstanceOf(ValidationError);
  return caught as ValidationError;
}

describe('planAssignment (RN45)', () => {
  it('starts the first plan without an end of a current plan', () => {
    expect(planAssignment(null, PLAN, '2026-10-18', TODAY)).toEqual({
      kind: 'start',
      startsOn: '2026-10-18',
      endCurrentOn: null,
    });
  });

  it('ends the current plan on the start of the new plan', () => {
    const next = { id: 'plan-b', priceCents: 50_000, period: 'QUARTERLY' as const };
    expect(planAssignment(CURRENT, next, '2026-10-18', TODAY)).toEqual({
      kind: 'start',
      startsOn: '2026-10-18',
      endCurrentOn: '2026-10-18',
    });
  });

  it('accepts a start on the same day as the current start (a correction)', () => {
    const next = { ...PLAN, id: 'plan-b' };
    expect(planAssignment(CURRENT, next, '2026-09-01', TODAY)).toMatchObject({ kind: 'start' });
  });

  it('refuses a start before the start of the current plan with a field error', () => {
    const next = { ...PLAN, id: 'plan-b' };
    let caught: unknown;
    try {
      planAssignment(CURRENT, next, '2026-08-31', TODAY);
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
    expect(planAssignment(CURRENT, PLAN, undefined, TODAY)).toEqual({ kind: 'unchanged' });
    expect(planAssignment(CURRENT, PLAN, CURRENT.startsOn, TODAY)).toEqual({ kind: 'unchanged' });
  });

  it('refuses a new date for the same plan with the same price and period (P2-A6)', () => {
    for (const startsOn of ['2026-10-18', '2026-01-01']) {
      const error = validationErrorOf(() => planAssignment(CURRENT, PLAN, startsOn, TODAY));
      expect(error.code).toBe('VALIDATION_FAILED');
      expect(error.extensions['errors']).toEqual([
        expect.objectContaining({
          path: 'startsOn',
          message: expect.stringContaining('2026-09-01'),
        }),
      ]);
    }
  });

  it('refuses a start after today (P2-A1)', () => {
    for (const current of [null, CURRENT]) {
      const next = { ...PLAN, id: 'plan-b' };
      const error = validationErrorOf(() => planAssignment(current, next, '2026-10-19', TODAY));
      expect(error.code).toBe('VALIDATION_FAILED');
      expect(error.extensions['errors']).toEqual([
        expect.objectContaining({ path: 'startsOn', message: expect.stringContaining(TODAY) }),
      ]);
    }
    // The same plan with a future date is also a future date, not an unchanged plan.
    expect(() => planAssignment(CURRENT, PLAN, '2026-11-01', TODAY)).toThrow(ValidationError);
  });

  it('accepts today and a past date', () => {
    const next = { ...PLAN, id: 'plan-b' };
    expect(planAssignment(null, next, TODAY, TODAY)).toMatchObject({ kind: 'start' });
    expect(planAssignment(null, next, '2025-01-01', TODAY)).toMatchObject({ kind: 'start' });
  });

  it('starts today when the request has no date', () => {
    const next = { ...PLAN, id: 'plan-b' };
    expect(planAssignment(CURRENT, next, undefined, TODAY)).toEqual({
      kind: 'start',
      startsOn: TODAY,
      endCurrentOn: TODAY,
    });
  });

  it('starts a new period for the same plan after a price or a period change', () => {
    expect(
      planAssignment(CURRENT, { ...PLAN, priceCents: 35_000 }, '2026-10-18', TODAY),
    ).toMatchObject({
      kind: 'start',
      endCurrentOn: '2026-10-18',
    });
    expect(
      planAssignment(CURRENT, { ...PLAN, period: 'YEARLY' }, '2026-10-18', TODAY),
    ).toMatchObject({
      kind: 'start',
    });
  });
});
