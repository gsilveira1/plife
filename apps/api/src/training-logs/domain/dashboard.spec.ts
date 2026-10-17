import { describe, expect, it } from 'vitest';
import { clientsInactiveFor } from './dashboard';

const now = new Date('2026-10-17T12:00:00Z');
const daysAgo = (days: number) => new Date(now.getTime() - days * 24 * 60 * 60 * 1000);

describe('clientsInactiveFor (phase 5)', () => {
  it('lists clients with no session in 14 days, the ones without any session first', () => {
    const result = clientsInactiveFor(
      [
        { id: 'a', name: 'Ana' },
        { id: 'b', name: 'Bruno' },
        { id: 'c', name: 'Carla' },
        { id: 'd', name: 'Davi' },
      ],
      new Map([
        ['a', daysAgo(2)],
        ['b', daysAgo(20)],
        ['c', daysAgo(30)],
      ]),
      now,
    );
    expect(result.map((r) => r.clientId)).toEqual(['d', 'c', 'b']);
    expect(result[0]).toEqual({ clientId: 'd', name: 'Davi', lastSessionAt: null });
    expect(result[1]?.lastSessionAt).toBe(daysAgo(30).toISOString());
  });

  it('treats exactly 14 days as inactive and 13 days as active', () => {
    const result = clientsInactiveFor(
      [
        { id: 'a', name: 'A' },
        { id: 'b', name: 'B' },
      ],
      new Map([
        ['a', daysAgo(14)],
        ['b', daysAgo(13)],
      ]),
      now,
    );
    expect(result.map((r) => r.clientId)).toEqual(['a']);
  });
});

