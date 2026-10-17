import { describe, expect, it } from 'vitest';
import { aggregateProgress } from './progress';

const d1 = new Date('2026-10-01T10:00:00Z');
const d2 = new Date('2026-10-03T10:00:00Z');

describe('aggregateProgress (phase 5)', () => {
  it('computes max load, volume = sum(reps x load), total reps, and sets for each session', () => {
    const points = aggregateProgress([
      { sessionId: 's2', date: d2, reps: 8, loadKg: '25.5', done: true },
      { sessionId: 's1', date: d1, reps: 10, loadKg: 20, done: true },
      { sessionId: 's1', date: d1, reps: 8, loadKg: 22.5, done: true },
      { sessionId: 's1', date: d1, reps: 12, loadKg: null, done: true },
    ]);
    expect(points).toEqual([
      {
        sessionId: 's1',
        date: d1.toISOString(),
        maxLoadKg: 22.5,
        totalVolumeKg: 380,
        totalReps: 30,
        sets: 3,
      },
      {
        sessionId: 's2',
        date: d2.toISOString(),
        maxLoadKg: 25.5,
        totalVolumeKg: 204,
        totalReps: 8,
        sets: 1,
      },
    ]);
  });

  it('ignores sets that are not done and sessions without load', () => {
    const points = aggregateProgress([
      { sessionId: 's1', date: d1, reps: 10, loadKg: 50, done: false },
      { sessionId: 's1', date: d1, reps: 15, loadKg: null, done: true },
    ]);
    expect(points).toEqual([
      {
        sessionId: 's1',
        date: d1.toISOString(),
        maxLoadKg: null,
        totalVolumeKg: 0,
        totalReps: 15,
        sets: 1,
      },
    ]);
  });

  it('returns an empty list without rows', () => {
    expect(aggregateProgress([])).toEqual([]);
  });
});
