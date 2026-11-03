import { describe, expect, it } from 'vitest';
import type { ClientRow } from './clients.mapper';
import { fromIsoDate, toClientDto, toClientSummary, toIsoDate } from './clients.mapper';

function row(overrides: Partial<ClientRow> = {}): ClientRow {
  return {
    id: '6f1c2e3a-5b7d-4c8e-9f0a-1b2c3d4e5f60',
    tenantId: '6f1c2e3a-5b7d-4c8e-9f0a-1b2c3d4e5f61',
    trainerId: '6f1c2e3a-5b7d-4c8e-9f0a-1b2c3d4e5f62',
    name: 'Ana',
    phone: '+55 11 99999-0000',
    birthDate: new Date('1990-05-20T00:00:00.000Z'),
    sex: 'FEMALE',
    goal: null,
    status: 'ACTIVE',
    paymentStatus: 'CURRENT',
    pinHash: '$argon2id$x',
    pinFailedAttempts: 0,
    pinLockedUntil: null,
    modality: 'HIBRIDO',
    consentAt: null,
    consentTermsVersion: null,
    medicalClearanceAlert: false,
    version: 3,
    createdAt: new Date('2026-10-17T10:00:00.000Z'),
    updatedAt: new Date('2026-10-17T11:00:00.000Z'),
    deletedAt: null,
    anonymizedAt: null,
    entitlements: [{ feature: 'SKINFOLD_ASSESSMENT', enabled: true }],
    magicLinks: [{ id: '6f1c2e3a-5b7d-4c8e-9f0a-1b2c3d4e5f70' }],
    sheets: [],
    ...overrides,
  };
}

describe('client mapper', () => {
  it('maps dates to ISO, the PIN to a flag, and the relations to ids', () => {
    const dto = toClientDto(row());
    expect(dto.birthDate).toBe('1990-05-20');
    expect(dto.hasPin).toBe(true);
    expect(dto.pinLockedUntil).toBeNull();
    expect(dto.activeLinkId).toBe('6f1c2e3a-5b7d-4c8e-9f0a-1b2c3d4e5f70');
    expect(dto.activeSheetId).toBeNull();
    expect(dto.entitlements).toEqual({ POSTURE_ASSESSMENT: false, SKINFOLD_ASSESSMENT: true });
    expect(dto.createdAt).toBe('2026-10-17T10:00:00.000Z');
    expect(dto).not.toHaveProperty('pinHash');
  });

  it('exposes the payment status in the detail and in the summary', () => {
    expect(toClientDto(row()).paymentStatus).toBe('CURRENT');
    expect(toClientDto(row({ paymentStatus: 'OVERDUE' })).paymentStatus).toBe('OVERDUE');
    expect(toClientSummary(row({ paymentStatus: 'OVERDUE' })).paymentStatus).toBe('OVERDUE');
  });

  it('reports the lock and the missing PIN', () => {
    const locked = new Date('2026-10-17T12:00:00.000Z');
    const dto = toClientDto(row({ pinHash: null, pinLockedUntil: locked }));
    expect(dto.hasPin).toBe(false);
    expect(dto.pinLockedUntil).toBe('2026-10-17T12:00:00.000Z');
  });

  it('the summary has only the list fields', () => {
    const summary = toClientSummary(row());
    expect(Object.keys(summary).sort()).toEqual([
      'activeSheetId',
      'hasPin',
      'id',
      'medicalClearanceAlert',
      'modality',
      'name',
      'paymentStatus',
      'status',
      'trainerId',
      'updatedAt',
    ]);
  });

  it('converts calendar dates in both directions', () => {
    expect(toIsoDate(null)).toBeNull();
    expect(fromIsoDate('2000-01-31')?.toISOString()).toBe('2000-01-31T00:00:00.000Z');
    expect(fromIsoDate(null)).toBeNull();
    expect(fromIsoDate(undefined)).toBeUndefined();
  });
});
