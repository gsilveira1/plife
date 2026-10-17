import { DomainError as RuleError } from '@personallife/assessments';
import { describe, expect, it } from 'vitest';
import { ConflictError, ForbiddenError, ValidationError } from '../common/errors/domain-error';
import { planActivation, toApiError } from './activation';

const draft = { id: 'd1', clientId: 'c1', status: 'DRAFT' as const, workoutSizes: [2, 1] };
const active = { id: 'a1', clientId: 'c1', status: 'ACTIVE' as const };

describe('planActivation (RN08, RN09, RN11)', () => {
  it('activates a draft with workouts when the client has no active sheet', () => {
    expect(planActivation(null, draft).transitions).toEqual([
      { sheetId: 'd1', from: 'DRAFT', to: 'ACTIVE' },
    ]);
  });

  it('archives the current active sheet in the same plan', () => {
    expect(planActivation(active, draft).transitions).toEqual([
      { sheetId: 'a1', from: 'ACTIVE', to: 'ARCHIVED' },
      { sheetId: 'd1', from: 'DRAFT', to: 'ACTIVE' },
    ]);
  });

  it('refuses a draft without workouts (400)', () => {
    expect(() => planActivation(null, { ...draft, workoutSizes: [] })).toThrow(ValidationError);
  });

  it('refuses a draft with an empty workout (400) and names the workout', () => {
    try {
      planActivation(null, { ...draft, workoutSizes: [1, 0] });
      expect.unreachable();
    } catch (error) {
      expect(error).toBeInstanceOf(ValidationError);
      expect((error as ValidationError).extensions['errors']).toEqual([
        { path: 'workouts[1].items', message: 'Add at least one exercise' },
      ]);
    }
  });

  it('maps an archived candidate to 409 SHEET_READ_ONLY', () => {
    try {
      planActivation(null, { ...draft, status: 'ARCHIVED' });
      expect.unreachable();
    } catch (error) {
      expect(error).toBeInstanceOf(ConflictError);
      expect((error as ConflictError).code).toBe('SHEET_READ_ONLY');
      expect((error as ConflictError).status).toBe(409);
    }
  });

  it('maps an already active candidate to 409 CONFLICT', () => {
    try {
      planActivation(active, { ...active, workoutSizes: [1] });
      expect.unreachable();
    } catch (error) {
      expect((error as ConflictError).code).toBe('CONFLICT');
    }
  });

  it('maps a different client to 403', () => {
    expect(() => planActivation({ ...active, clientId: 'c2' }, draft)).toThrow(ForbiddenError);
  });
});

describe('toApiError', () => {
  it('passes a non-rule error through', () => {
    const error = new Error('boom');
    expect(toApiError(error)).toBe(error);
  });

  it('wraps a non-error value', () => {
    expect(toApiError('x')).toBeInstanceOf(Error);
  });

  it('maps an unknown rule code to a 409 DomainError with the same code', () => {
    const mapped = toApiError(new RuleError('NO_ACTIVE_SHEET', 'x')) as ConflictError;
    expect(mapped.code).toBe('NO_ACTIVE_SHEET');
    expect(mapped.status).toBe(409);
  });
});
