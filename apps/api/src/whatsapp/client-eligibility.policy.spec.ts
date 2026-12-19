import { describe, expect, it } from 'vitest';
import { ClientEligibilityPolicy } from './client-eligibility.policy';
import type { PortfolioClient } from './client-eligibility.policy';

const policy = new ClientEligibilityPolicy();

function client(overrides: Partial<PortfolioClient> = {}): PortfolioClient {
  return { id: 'c1', status: 'ACTIVE', paymentStatus: 'CURRENT', ...overrides };
}

describe('ClientEligibilityPolicy', () => {
  it('allows a recipient whose every matching client is ACTIVE and CURRENT', () => {
    expect(policy.evaluate([client()])).toEqual({ eligible: true });
    expect(policy.evaluate([client(), client({ id: 'c2' })])).toEqual({ eligible: true });
  });

  it('blocks a phone that matches no client of the tenant (NOT_IN_PORTFOLIO)', () => {
    expect(policy.evaluate([])).toEqual({ eligible: false, reason: 'NOT_IN_PORTFOLIO' });
  });

  it('blocks an INACTIVE client (CLIENT_INACTIVE)', () => {
    expect(policy.evaluate([client({ status: 'INACTIVE' })])).toEqual({
      eligible: false,
      reason: 'CLIENT_INACTIVE',
    });
  });

  it('blocks an OVERDUE client (CLIENT_OVERDUE)', () => {
    expect(policy.evaluate([client({ paymentStatus: 'OVERDUE' })])).toEqual({
      eligible: false,
      reason: 'CLIENT_OVERDUE',
    });
  });

  it('blocks a shared phone when any matching client is blocked', () => {
    expect(policy.evaluate([client(), client({ id: 'c2', paymentStatus: 'OVERDUE' })])).toEqual({
      eligible: false,
      reason: 'CLIENT_OVERDUE',
    });
    expect(policy.evaluate([client({ id: 'c2', status: 'INACTIVE' }), client()])).toEqual({
      eligible: false,
      reason: 'CLIENT_INACTIVE',
    });
  });

  it('precedence: CLIENT_INACTIVE wins over CLIENT_OVERDUE (same client and across clients)', () => {
    expect(policy.evaluate([client({ status: 'INACTIVE', paymentStatus: 'OVERDUE' })])).toEqual({
      eligible: false,
      reason: 'CLIENT_INACTIVE',
    });
    expect(
      policy.evaluate([
        client({ id: 'c1', paymentStatus: 'OVERDUE' }),
        client({ id: 'c2', status: 'INACTIVE' }),
      ]),
    ).toEqual({ eligible: false, reason: 'CLIENT_INACTIVE' });
  });
});
