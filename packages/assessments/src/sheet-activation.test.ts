import { describe, expect, it } from 'vitest';
import { DomainError } from './errors.js';
import { sheetActivationPlan } from './sheet-activation.js';

const draft = { id: 'draft-1', clientId: 'c1', status: 'DRAFT' as const };
const active = { id: 'active-1', clientId: 'c1', status: 'ACTIVE' as const };
const archived = { id: 'old-1', clientId: 'c1', status: 'ARCHIVED' as const };

describe('sheetActivationPlan (RN08, RN09, RN11)', () => {
  it('activates a draft when the client has no active sheet', () => {
    expect(sheetActivationPlan(null, draft)).toEqual({
      transitions: [{ sheetId: 'draft-1', from: 'DRAFT', to: 'ACTIVE' }],
    });
  });

  it('archives the current active sheet before it activates the draft', () => {
    expect(sheetActivationPlan(active, draft)).toEqual({
      transitions: [
        { sheetId: 'active-1', from: 'ACTIVE', to: 'ARCHIVED' },
        { sheetId: 'draft-1', from: 'DRAFT', to: 'ACTIVE' },
      ],
    });
  });

  it('refuses an archived sheet (read only)', () => {
    expect(() => sheetActivationPlan(active, archived)).toThrow(DomainError);
    try {
      sheetActivationPlan(null, archived);
    } catch (error) {
      expect(error).toBeInstanceOf(DomainError);
      expect((error as DomainError).code).toBe('SHEET_READ_ONLY');
    }
  });

  it('refuses a sheet that is already active', () => {
    expect(() => sheetActivationPlan(active, active)).toThrow(DomainError);
    try {
      sheetActivationPlan(active, active);
    } catch (error) {
      expect((error as DomainError).code).toBe('CONFLICT');
    }
  });

  it('refuses a current sheet that is not active (invariant of RN08)', () => {
    expect(() => sheetActivationPlan(draft, { ...draft, id: 'draft-2' })).toThrow(DomainError);
    try {
      sheetActivationPlan(archived, draft);
    } catch (error) {
      expect((error as DomainError).code).toBe('CONFLICT');
    }
  });

  it('refuses sheets of two different clients', () => {
    expect(() => sheetActivationPlan(active, { ...draft, clientId: 'c2' })).toThrow(DomainError);
    try {
      sheetActivationPlan(active, { ...draft, clientId: 'c2' });
    } catch (error) {
      expect((error as DomainError).code).toBe('FORBIDDEN');
    }
  });
});

describe('DomainError', () => {
  it('carries a machine-readable code and a name', () => {
    const error = new DomainError('CONFLICT', 'already active');
    expect(error.code).toBe('CONFLICT');
    expect(error.name).toBe('DomainError');
    expect(error.message).toBe('already active');
    expect(error).toBeInstanceOf(Error);
  });
});
