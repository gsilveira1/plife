import { describe, expect, it } from 'vitest';
import { canRecordSession } from './session-rules.js';

describe('canRecordSession (RN25)', () => {
  it('CONSULTORIA accepts only the client link in self-guided mode', () => {
    expect(canRecordSession('CONSULTORIA', 'CLIENT_LINK', 'SELF_GUIDED')).toBe(true);
    expect(canRecordSession('CONSULTORIA', 'CLIENT_LINK', 'IN_PERSON')).toBe(false);
    expect(canRecordSession('CONSULTORIA', 'TRAINER', 'IN_PERSON')).toBe(false);
    expect(canRecordSession('CONSULTORIA', 'TRAINER', 'SELF_GUIDED')).toBe(false);
  });

  it.each(['PRESENCIAL', 'HIBRIDO'] as const)(
    '%s accepts both recorders and both modes',
    (modality) => {
      expect(canRecordSession(modality, 'CLIENT_LINK', 'SELF_GUIDED')).toBe(true);
      expect(canRecordSession(modality, 'CLIENT_LINK', 'IN_PERSON')).toBe(true);
      expect(canRecordSession(modality, 'TRAINER', 'IN_PERSON')).toBe(true);
      expect(canRecordSession(modality, 'TRAINER', 'SELF_GUIDED')).toBe(true);
    },
  );
});
