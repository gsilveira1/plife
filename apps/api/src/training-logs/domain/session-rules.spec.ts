import { describe, expect, it } from 'vitest';
import { DomainError } from '../../common/errors/domain-error';
import {
  assertSessionAllowed,
  modalityAt,
  nextWorkoutIdOf,
  sessionFinishedAt,
  sheetAcceptsSessionAt,
  workoutOfSheet,
} from './session-rules';

const workouts = [
  { id: 'c', order: 2 },
  { id: 'a', order: 0 },
  { id: 'b', order: 1 },
];

describe('nextWorkoutIdOf (RN21)', () => {
  it('is the first workout without a finished session', () => {
    expect(nextWorkoutIdOf(workouts, null)).toBe('a');
  });

  it('rotates A -> B -> C -> A', () => {
    expect(nextWorkoutIdOf(workouts, 'a')).toBe('b');
    expect(nextWorkoutIdOf(workouts, 'b')).toBe('c');
    expect(nextWorkoutIdOf(workouts, 'c')).toBe('a');
  });

  it('falls back to the first workout when the last finished one is not in the sheet', () => {
    expect(nextWorkoutIdOf(workouts, 'other')).toBe('a');
  });

  it('is null for a sheet without workouts', () => {
    expect(nextWorkoutIdOf([], 'a')).toBeNull();
  });
});

describe('assertSessionAllowed (RN25 matrix)', () => {
  const cases: [string, 'CLIENT_LINK' | 'TRAINER', 'IN_PERSON' | 'SELF_GUIDED', boolean][] = [
    ['PRESENCIAL', 'TRAINER', 'IN_PERSON', true],
    ['PRESENCIAL', 'TRAINER', 'SELF_GUIDED', true],
    ['PRESENCIAL', 'CLIENT_LINK', 'IN_PERSON', true],
    ['PRESENCIAL', 'CLIENT_LINK', 'SELF_GUIDED', true],
    ['HIBRIDO', 'TRAINER', 'IN_PERSON', true],
    ['HIBRIDO', 'TRAINER', 'SELF_GUIDED', true],
    ['HIBRIDO', 'CLIENT_LINK', 'IN_PERSON', true],
    ['HIBRIDO', 'CLIENT_LINK', 'SELF_GUIDED', true],
    ['CONSULTORIA', 'CLIENT_LINK', 'SELF_GUIDED', true],
    ['CONSULTORIA', 'CLIENT_LINK', 'IN_PERSON', false],
    ['CONSULTORIA', 'TRAINER', 'IN_PERSON', false],
    ['CONSULTORIA', 'TRAINER', 'SELF_GUIDED', false],
  ];

  it.each(cases)('%s + %s + %s -> allowed=%s', (modality, recordedBy, mode, allowed) => {
    const run = () =>
      assertSessionAllowed(modality as 'PRESENCIAL' | 'CONSULTORIA' | 'HIBRIDO', recordedBy, mode);
    if (allowed) {
      expect(run).not.toThrow();
    } else {
      expect(run).toThrow(DomainError);
      try {
        run();
      } catch (error) {
        expect((error as DomainError).code).toBe('MODALITY_MODE_MISMATCH');
        expect((error as DomainError).status).toBe(409);
      }
    }
  });
});

describe('sheetAcceptsSessionAt (section 6.3)', () => {
  const t = (iso: string) => new Date(iso);

  it('accepts any start on an ACTIVE sheet', () => {
    expect(
      sheetAcceptsSessionAt(
        { status: 'ACTIVE', activatedAt: t('2026-10-01T00:00:00Z'), archivedAt: null },
        t('2026-09-01T00:00:00Z'),
      ),
    ).toBe(true);
  });

  it('refuses a DRAFT sheet', () => {
    expect(
      sheetAcceptsSessionAt(
        { status: 'DRAFT', activatedAt: null, archivedAt: null },
        t('2026-10-01T00:00:00Z'),
      ),
    ).toBe(false);
  });

  it('accepts an ARCHIVED sheet only for a start inside its active window', () => {
    const archived = {
      status: 'ARCHIVED' as const,
      activatedAt: t('2026-10-01T00:00:00Z'),
      archivedAt: t('2026-10-10T00:00:00Z'),
    };
    expect(sheetAcceptsSessionAt(archived, t('2026-10-05T00:00:00Z'))).toBe(true);
    expect(sheetAcceptsSessionAt(archived, t('2026-10-01T00:00:00Z'))).toBe(true);
    expect(sheetAcceptsSessionAt(archived, t('2026-10-10T00:00:00Z'))).toBe(false);
    expect(sheetAcceptsSessionAt(archived, t('2026-10-11T00:00:00Z'))).toBe(false);
    expect(sheetAcceptsSessionAt(archived, t('2026-09-30T00:00:00Z'))).toBe(false);
  });

  it('refuses an ARCHIVED sheet that was never activated', () => {
    expect(
      sheetAcceptsSessionAt(
        { status: 'ARCHIVED', activatedAt: null, archivedAt: t('2026-10-10T00:00:00Z') },
        t('2026-10-05T00:00:00Z'),
      ),
    ).toBe(false);
  });
});

describe('modalityAt (RN24, RN25)', () => {
  const t = (iso: string) => new Date(iso);
  const history = [
    {
      from: 'PRESENCIAL' as const,
      to: 'CONSULTORIA' as const,
      changedAt: t('2026-10-05T00:00:00Z'),
    },
    { from: 'CONSULTORIA' as const, to: 'HIBRIDO' as const, changedAt: t('2026-10-10T00:00:00Z') },
  ];

  it('uses the latest change before the start', () => {
    expect(modalityAt(history, 'HIBRIDO', t('2026-10-07T00:00:00Z'))).toBe('CONSULTORIA');
    expect(modalityAt(history, 'HIBRIDO', t('2026-10-10T00:00:00Z'))).toBe('HIBRIDO');
  });

  it('uses the origin of the first change before any change', () => {
    expect(modalityAt(history, 'HIBRIDO', t('2026-10-01T00:00:00Z'))).toBe('PRESENCIAL');
  });

  it('uses the current modality without history', () => {
    expect(modalityAt([], 'CONSULTORIA', t('2026-10-01T00:00:00Z'))).toBe('CONSULTORIA');
    expect(
      modalityAt(
        [{ from: null, to: 'PRESENCIAL', changedAt: t('2026-10-05T00:00:00Z') }],
        'PRESENCIAL',
        t('2026-10-01T00:00:00Z'),
      ),
    ).toBe('PRESENCIAL');
  });
});

describe('workoutOfSheet', () => {
  const sheet = {
    workouts: [
      { id: 'w-a', order: 0 },
      { id: 'w-b', order: 1 },
    ],
  };

  it('gives the workout with the id', () => {
    expect(workoutOfSheet(sheet, 'w-b')).toEqual({ id: 'w-b', order: 1 });
  });

  it('throws VALIDATION_FAILED on the workoutId path for an unknown workout', () => {
    expect(() => workoutOfSheet(sheet, 'w-x')).toThrow(
      expect.objectContaining({
        code: 'VALIDATION_FAILED',
        status: 400,
        message: 'Workout does not belong to the sheet',
        extensions: { errors: [{ path: 'workoutId', message: 'Unknown workout for this sheet' }] },
      }),
    );
  });
});

describe('sessionFinishedAt', () => {
  const startedAt = new Date('2026-10-18T10:00:00.000Z');

  it('gives null when the session has no end', () => {
    expect(sessionFinishedAt(undefined, startedAt)).toBeNull();
  });

  it('accepts an end equal to the start or after it', () => {
    expect(sessionFinishedAt('2026-10-18T10:00:00.000Z', startedAt)).toEqual(startedAt);
    expect(sessionFinishedAt('2026-10-18T11:00:00.000Z', startedAt)).toEqual(
      new Date('2026-10-18T11:00:00.000Z'),
    );
  });

  it('throws VALIDATION_FAILED on the finishedAt path for an end before the start', () => {
    expect(() => sessionFinishedAt('2026-10-18T09:59:59.999Z', startedAt)).toThrow(
      expect.objectContaining({
        code: 'VALIDATION_FAILED',
        extensions: { errors: [{ path: 'finishedAt', message: 'Must be after startedAt' }] },
      }),
    );
  });
});
