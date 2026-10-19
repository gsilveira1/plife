import { describe, expect, it } from 'vitest';
import { Prisma } from '../generated/prisma/client';
import { toAssessmentDto, toEvolutionPoint } from './assessment.mapper';
import type { AssessmentRow } from './assessment.mapper';
import { ASSESSMENT_CURSOR } from './cursor';

const ID = '6f1c2e3a-5b7d-4c8e-9f0a-1b2c3d4e5f70';
const base = {
  id: ID,
  tenantId: '6f1c2e3a-5b7d-4c8e-9f0a-1b2c3d4e5f61',
  clientId: '6f1c2e3a-5b7d-4c8e-9f0a-1b2c3d4e5f62',
  trainerId: '6f1c2e3a-5b7d-4c8e-9f0a-1b2c3d4e5f60',
  performedAt: new Date('2026-10-17T10:00:00.000Z'),
  notes: null,
  createdAt: new Date('2026-10-17T10:05:00.000Z'),
};
const d = (value: string) => new Prisma.Decimal(value);

describe('assessment mapper', () => {
  it('maps a skinfold row (Decimal to number, JSON folds and girths, result block)', () => {
    const row: AssessmentRow = {
      ...base,
      type: 'SKINFOLD',
      posture: null,
      skinfold: {
        assessmentId: ID,
        tenantId: base.tenantId,
        protocol: 'JP7_SIRI',
        formulaVersion: 1,
        sex: 'MALE',
        ageYears: 34,
        heightCm: d('170.0'),
        weightKg: d('52.0'),
        targetFatPct: d('15.0'),
        folds: {
          chest: 5,
          triceps: 7,
          midaxillary: 3,
          subscapular: 5,
          thigh: 10,
          suprailiac: 3,
          abdominal: 11,
        },
        girths: { waist: 70.5 },
        sumFoldsMm: d('44.0'),
        bodyDensity: d('1.08412'),
        fatPct: d('6.59'),
        fatMassKg: d('3.43'),
        leanMassKg: d('48.57'),
        idealWeightKg: d('57.15'),
      },
    };
    const dto = toAssessmentDto(row);
    expect(dto).toEqual({
      id: ID,
      clientId: base.clientId,
      trainerId: base.trainerId,
      type: 'SKINFOLD',
      performedAt: '2026-10-17T10:00:00.000Z',
      notes: null,
      createdAt: '2026-10-17T10:05:00.000Z',
      sex: 'MALE',
      ageYears: 34,
      heightCm: 170,
      weightKg: 52,
      folds: {
        chest: 5,
        triceps: 7,
        midaxillary: 3,
        subscapular: 5,
        thigh: 10,
        suprailiac: 3,
        abdominal: 11,
      },
      girths: { waist: 70.5 },
      result: {
        protocol: 'JP7_SIRI',
        formulaVersion: 1,
        targetFatPct: 15,
        sumFoldsMm: 44,
        bodyDensity: 1.08412,
        fatPct: 6.59,
        fatMassKg: 3.43,
        leanMassKg: 48.57,
        idealWeightKg: 57.15,
      },
    });
    expect(toEvolutionPoint(row)).toEqual({
      assessmentId: ID,
      performedAt: '2026-10-17T10:00:00.000Z',
      weightKg: 52,
      fatPct: 6.59,
      leanMassKg: 48.57,
      girths: { waist: 70.5 },
    });
  });

  it('maps a posture row with the signed photos', () => {
    const row: AssessmentRow = {
      ...base,
      type: 'POSTURE',
      notes: 'obs',
      skinfold: null,
      posture: {
        assessmentId: ID,
        tenantId: base.tenantId,
        checklistVersion: 1,
        findings: [{ view: 'ANTERIOR', deviation: 'KNEE_VALGUS', severity: 'MILD' }],
        photoKeys: ['tenants/t/POSTURE_PHOTO/a.jpg'],
      },
    };
    const dto = toAssessmentDto(row, {
      urls: [{ key: 'tenants/t/POSTURE_PHOTO/a.jpg', url: 'https://x/a' }],
      unavailable: false,
    });
    expect(dto).toMatchObject({
      type: 'POSTURE',
      notes: 'obs',
      checklistVersion: 1,
      findings: [{ view: 'ANTERIOR', deviation: 'KNEE_VALGUS', severity: 'MILD' }],
      photos: [{ key: 'tenants/t/POSTURE_PHOTO/a.jpg', url: 'https://x/a' }],
    });
  });

  it('fails loudly on a row without its detail', () => {
    expect(() =>
      toAssessmentDto({ ...base, type: 'SKINFOLD', skinfold: null, posture: null }),
    ).toThrow(/no skinfold row/);
  });

  it('round-trips the list cursor and rejects garbage', () => {
    const cursor = ASSESSMENT_CURSOR.encode({ performedAt: base.performedAt, id: ID });
    expect(ASSESSMENT_CURSOR.decode(cursor)).toEqual({ performedAt: base.performedAt, id: ID });
    expect(() => ASSESSMENT_CURSOR.decode('bm9wZQ')).toThrow(/Invalid cursor/);
  });
});
