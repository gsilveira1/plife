import { describe, expect, it } from 'vitest';
import { clientUpdateAuditReason } from './client-update-audit';

const existing = { status: 'ACTIVE', paymentStatus: 'CURRENT' } as const;

describe('clientUpdateAuditReason', () => {
  it('is null when neither the status nor the payment status changes', () => {
    expect(clientUpdateAuditReason(existing, {})).toBeNull();
    expect(
      clientUpdateAuditReason(existing, { status: 'ACTIVE', paymentStatus: 'CURRENT' }),
    ).toBeNull();
  });

  it('keeps the legacy `status:<value>` reason for a status change', () => {
    expect(clientUpdateAuditReason(existing, { status: 'INACTIVE' })).toBe('status:INACTIVE');
  });

  it('audits a payment status change', () => {
    expect(clientUpdateAuditReason(existing, { paymentStatus: 'OVERDUE' })).toBe(
      'paymentStatus:OVERDUE',
    );
  });

  it('audits both changes in one row', () => {
    expect(
      clientUpdateAuditReason(existing, {
        status: 'INACTIVE',
        paymentStatus: 'OVERDUE',
      }),
    ).toBe('status:INACTIVE,paymentStatus:OVERDUE');
  });
});
