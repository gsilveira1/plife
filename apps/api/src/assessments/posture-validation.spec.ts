import { describe, expect, it } from 'vitest';
import { ValidationError } from '../common/errors/domain-error';
import { assertPostureFindings, postureFindingErrors } from './posture-validation';

describe('posture findings validation (RN33, section 8.5)', () => {
  it('accepts deviations that belong to their view', () => {
    expect(
      postureFindingErrors([
        { view: 'ANTERIOR', deviation: 'KNEE_VALGUS', severity: 'MILD' },
        { view: 'POSTERIOR', deviation: 'SCOLIOSIS', severity: 'MODERATE', note: 'leve à direita' },
        { view: 'LATERAL_R', deviation: 'HEAD_FORWARD', severity: 'SEVERE' },
        { view: 'LATERAL_L', deviation: 'HEAD_FORWARD', severity: 'SEVERE' },
      ]),
    ).toEqual([]);
  });

  it('rejects a deviation of another view with the index in the path', () => {
    const errors = postureFindingErrors([
      { view: 'ANTERIOR', deviation: 'KNEE_VALGUS', severity: 'MILD' },
      { view: 'ANTERIOR', deviation: 'HEAD_FORWARD', severity: 'MILD' },
      { view: 'LATERAL_R', deviation: 'SCOLIOSIS', severity: 'MILD' },
    ]);
    expect(errors.map((e) => e.path)).toEqual(['findings.1.deviation', 'findings.2.deviation']);
  });

  it('rejects the same deviation twice in one view, but allows it in two views', () => {
    expect(
      postureFindingErrors([
        { view: 'POSTERIOR', deviation: 'SHOULDER_ELEVATED', severity: 'MILD' },
        { view: 'POSTERIOR', deviation: 'SHOULDER_ELEVATED', severity: 'SEVERE' },
      ]).map((e) => e.path),
    ).toEqual(['findings.1']);
    expect(
      postureFindingErrors([
        { view: 'ANTERIOR', deviation: 'SHOULDER_ELEVATED', severity: 'MILD' },
        { view: 'POSTERIOR', deviation: 'SHOULDER_ELEVATED', severity: 'MILD' },
      ]),
    ).toEqual([]);
  });

  it('throws a 400 VALIDATION_FAILED with the field errors', () => {
    expect(() =>
      assertPostureFindings([{ view: 'ANTERIOR', deviation: 'HEAD_FORWARD', severity: 'MILD' }]),
    ).toThrow(ValidationError);
    try {
      assertPostureFindings([{ view: 'ANTERIOR', deviation: 'HEAD_FORWARD', severity: 'MILD' }]);
    } catch (error) {
      expect((error as ValidationError).extensions['errors']).toHaveLength(1);
    }
    expect(() => assertPostureFindings([])).not.toThrow();
  });
});
