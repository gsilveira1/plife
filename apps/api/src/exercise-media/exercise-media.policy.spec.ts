import { describe, expect, it } from 'vitest';
import { ForbiddenError, NotFoundError } from '../common/errors/domain-error';
import { ExerciseMediaPolicy } from './exercise-media.policy';

const TENANT_A = '00000000-0000-4000-8000-00000000000a';
const TENANT_B = '00000000-0000-4000-8000-00000000000b';
const EXERCISE = '00000000-0000-4000-8000-0000000000e1';
const OTHER_EXERCISE = '00000000-0000-4000-8000-0000000000e2';

const tenantA = { tenantId: TENANT_A };
const platform = { tenantId: null };
const media = (tenantId: string | null, overrides: Partial<{ deletedAt: Date | null }> = {}) => ({
  tenantId,
  exerciseId: EXERCISE,
  deletedAt: null,
  ...overrides,
});

describe('ExerciseMediaPolicy.canTarget (RN37)', () => {
  it('lets a tenant target its own exercises and the platform exercises', () => {
    expect(ExerciseMediaPolicy.canTarget(tenantA, { tenantId: TENANT_A })).toBe(true);
    expect(ExerciseMediaPolicy.canTarget(tenantA, { tenantId: null })).toBe(true);
    expect(ExerciseMediaPolicy.canTarget(tenantA, { tenantId: TENANT_B })).toBe(false);
  });

  it('lets the platform target only the platform exercises', () => {
    expect(ExerciseMediaPolicy.canTarget(platform, { tenantId: null })).toBe(true);
    expect(ExerciseMediaPolicy.canTarget(platform, { tenantId: TENANT_A })).toBe(false);
  });
});

describe('ExerciseMediaPolicy.assertWritable', () => {
  it('accepts the own row of the exercise', () => {
    expect(() =>
      ExerciseMediaPolicy.assertWritable(tenantA, EXERCISE, media(TENANT_A)),
    ).not.toThrow();
    expect(() => ExerciseMediaPolicy.assertWritable(platform, EXERCISE, media(null))).not.toThrow();
  });

  it('answers 404 for a missing row, a deleted row, or a row of another exercise', () => {
    expect(() => ExerciseMediaPolicy.assertWritable(tenantA, EXERCISE, null)).toThrow(
      NotFoundError,
    );
    expect(() =>
      ExerciseMediaPolicy.assertWritable(
        tenantA,
        EXERCISE,
        media(TENANT_A, { deletedAt: new Date() }),
      ),
    ).toThrow(NotFoundError);
    expect(() =>
      ExerciseMediaPolicy.assertWritable(tenantA, OTHER_EXERCISE, media(TENANT_A)),
    ).toThrow(NotFoundError);
  });

  it('answers 404 for a row of another tenant (also through the admin connection)', () => {
    expect(() => ExerciseMediaPolicy.assertWritable(tenantA, EXERCISE, media(TENANT_B))).toThrow(
      NotFoundError,
    );
    expect(() => ExerciseMediaPolicy.assertWritable(platform, EXERCISE, media(TENANT_A))).toThrow(
      NotFoundError,
    );
  });

  it('answers 403 when a tenant tries to change a platform row', () => {
    expect(() => ExerciseMediaPolicy.assertWritable(tenantA, EXERCISE, media(null))).toThrow(
      ForbiddenError,
    );
  });
});
