import { describe, expect, it } from 'vitest';
import type { Workout } from '@personallife/contracts';
import {
  buildPayload,
  createIdAssigner,
  initialDraft,
  initialSets,
  toLocalInput,
  type RecordDraft,
} from './recordSessionForm.ts';

const EX1 = '11111111-1111-4111-8111-111111111111';
const EX2 = '22222222-2222-4222-8222-222222222222';
const SHEET = '99999999-9999-4999-8999-999999999999';

const workoutA: Workout = {
  id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
  name: 'Treino A',
  order: 0,
  items: [
    {
      id: 'row-1',
      exerciseId: EX1,
      order: 0,
      sets: 2,
      reps: '8-12',
      load: '20kg',
      restSeconds: 60,
      notes: null,
    },
    {
      id: 'row-2',
      exerciseId: EX2,
      order: 1,
      sets: 1,
      reps: 'até a falha',
      load: null,
      restSeconds: null,
      notes: null,
    },
  ],
};

function draft(overrides: Partial<RecordDraft> = {}): RecordDraft {
  return {
    ...initialDraft(workoutA, Date.parse('2026-10-17T12:00:00')),
    startedAtLocal: '2026-10-17T10:00',
    ...overrides,
  };
}

describe('initialSets', () => {
  it('creates one row for each prescribed set, filled with the prescription', () => {
    const sets = initialSets(workoutA);
    expect(sets['row-1']).toEqual([
      { done: true, reps: '8', load: '20' },
      { done: true, reps: '8', load: '20' },
    ]);
    expect(sets['row-2']).toEqual([{ done: true, reps: '', load: '' }]);
  });
});

describe('initialDraft', () => {
  it('defaults to the first workout, IN_PERSON, and a start one hour before now', () => {
    const now = Date.parse('2026-10-17T12:30:00');
    const value = initialDraft(workoutA, now);
    expect(value.workoutId).toBe(workoutA.id);
    expect(value.mode).toBe('IN_PERSON');
    expect(value.startedAtLocal).toBe(toLocalInput(now - 3_600_000));
    expect(value.durationMinutes).toBe('60');
  });
});

describe('buildPayload', () => {
  it('builds a complete session with numbered sets and the finish time', () => {
    const result = buildPayload(SHEET, workoutA, draft({ effort: '7' }));
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    const startedAt = new Date('2026-10-17T10:00').toISOString();
    const finishedAt = new Date(Date.parse('2026-10-17T10:00') + 3_600_000).toISOString();
    expect(result.payload).toEqual({
      sheetId: SHEET,
      workoutId: workoutA.id,
      startedAt,
      finishedAt,
      mode: 'IN_PERSON',
      perceivedEffort: 7,
      sets: [
        { exerciseId: EX1, setNumber: 1, reps: 8, loadKg: 20, done: true, loggedAt: finishedAt },
        { exerciseId: EX1, setNumber: 2, reps: 8, loadKg: 20, done: true, loggedAt: finishedAt },
        { exerciseId: EX2, setNumber: 1, done: true, loggedAt: finishedAt },
      ],
    });
  });

  it('skips the rows that are not done and keeps the numbers in sequence', () => {
    const base = draft();
    base.sets['row-1'] = [
      { done: false, reps: '8', load: '20' },
      { done: true, reps: '10', load: '22,5' },
    ];
    const result = buildPayload(SHEET, workoutA, base);
    if (!result.ok) throw new Error('expected a payload');
    expect(result.payload.sets[0]).toMatchObject({ setNumber: 1, reps: 10, loadKg: 22.5 });
    expect(result.payload.perceivedEffort).toBeUndefined();
  });

  it('refuses a draft without a start, with a bad duration, or with no done set', () => {
    expect(buildPayload(SHEET, workoutA, draft({ startedAtLocal: '' }))).toEqual({
      ok: false,
      errors: { startedAtLocal: 'required' },
    });
    expect(buildPayload(SHEET, workoutA, draft({ durationMinutes: '0' }))).toEqual({
      ok: false,
      errors: { durationMinutes: 'invalid' },
    });
    const none = draft();
    none.sets = {
      'row-1': [
        { done: false, reps: '', load: '' },
        { done: false, reps: '', load: '' },
      ],
      'row-2': [{ done: false, reps: '', load: '' }],
    };
    expect(buildPayload(SHEET, workoutA, none)).toEqual({
      ok: false,
      errors: { sets: 'required' },
    });
  });

  it('marks a set with negative or fractional reps as invalid', () => {
    const bad = draft();
    bad.sets['row-1'] = [
      { done: true, reps: '-1', load: '' },
      { done: true, reps: '2.5', load: '' },
    ];
    const result = buildPayload(SHEET, workoutA, bad);
    expect(result).toEqual({
      ok: false,
      errors: { 'set:row-1:0': 'invalid', 'set:row-1:1': 'invalid' },
    });
  });

  it('refuses a workout that does not match the draft', () => {
    expect(buildPayload(SHEET, undefined, draft())).toMatchObject({
      ok: false,
      errors: { workoutId: 'required' },
    });
  });
});

describe('createIdAssigner', () => {
  it('keeps the ids for the same payload and gives new ids for a changed payload', () => {
    let n = 0;
    const assign = createIdAssigner(
      () => `00000000-0000-4000-8000-${String(++n).padStart(12, '0')}`,
    );
    const result = buildPayload(SHEET, workoutA, draft());
    if (!result.ok) throw new Error('expected a payload');
    const first = assign(result.payload);
    const retry = assign(structuredClone(result.payload));
    expect(retry).toBe(first);
    expect(new Set([first.id, ...first.sets.map((s) => s.id)]).size).toBe(4);
    const changed = assign({ ...result.payload, perceivedEffort: 5 });
    expect(changed.id).not.toBe(first.id);
  });
});
