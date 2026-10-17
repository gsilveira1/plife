import { describe, expect, it } from 'vitest';
import { daysBefore, INACTIVE_AFTER_DAYS, SESSIONS_WINDOW_DAYS } from './dashboard';

const now = new Date('2026-10-17T12:00:00Z');

describe('daysBefore (phase 5)', () => {
  it('gives the start of the session window and the inactivity threshold', () => {
    expect(daysBefore(now, SESSIONS_WINDOW_DAYS).toISOString()).toBe('2026-10-10T12:00:00.000Z');
    expect(daysBefore(now, INACTIVE_AFTER_DAYS).toISOString()).toBe('2026-10-03T12:00:00.000Z');
  });

  it('does not change the date that it receives', () => {
    daysBefore(now, 3);
    expect(now.toISOString()).toBe('2026-10-17T12:00:00.000Z');
  });
});
