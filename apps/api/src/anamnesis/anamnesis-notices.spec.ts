import { describe, expect, it } from 'vitest';
import {
  ANAMNESIS_READ_NOTICE_TYPES,
  anamnesisNoticeKey,
  anamnesisNoticeSubject,
  submittedNoticeType,
} from './anamnesis-notices';

const ANAMNESIS = '6f1c2e3a-5b7d-4c8e-9f0a-1b2c3d4e5f05';
const CLIENT = '6f1c2e3a-5b7d-4c8e-9f0a-1b2c3d4e5f02';

describe('anamnesis notices (notices plan, step 4)', () => {
  it('a submit raises MEDICAL_CLEARANCE with the RN38 alert, else ANAMNESIS_SUBMITTED (never both)', () => {
    expect(submittedNoticeType(true)).toBe('MEDICAL_CLEARANCE');
    expect(submittedNoticeType(false)).toBe('ANAMNESIS_SUBMITTED');
  });

  it('the trainer read resolves the two submit types', () => {
    expect([...ANAMNESIS_READ_NOTICE_TYPES].sort()).toEqual([
      'ANAMNESIS_SUBMITTED',
      'MEDICAL_CLEARANCE',
    ]);
  });

  it('the subject has the anamnesis key and the ids only (RC05)', () => {
    expect(anamnesisNoticeKey(ANAMNESIS)).toBe(`anamnesis:${ANAMNESIS}`);
    expect(anamnesisNoticeSubject({ id: ANAMNESIS, clientId: CLIENT })).toEqual({
      subjectKey: `anamnesis:${ANAMNESIS}`,
      clientId: CLIENT,
      anamnesisId: ANAMNESIS,
    });
  });
});
