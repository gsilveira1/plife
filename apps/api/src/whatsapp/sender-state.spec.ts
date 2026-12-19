import { describe, expect, it } from 'vitest';
import { RECONNECT_GRACE_MS, isReconnecting, nextSenderState } from './sender-state';
import type { SenderState } from './sender-state';

const T0 = new Date('2026-12-19T12:00:00.000Z');
const later = (ms: number) => new Date(T0.getTime() + ms);

const WAITING: SenderState = {
  status: 'connecting',
  phoneMasked: null,
  lastStatusReason: null,
  connectedAt: null,
  disconnectedAt: null,
};
const CONNECTED = nextSenderState(WAITING, { state: 'open', phone: '5511987654321' }, T0);

describe('nextSenderState', () => {
  it('open: stores the masked phone and the start of the pairing', () => {
    expect(CONNECTED).toEqual({
      status: 'connected',
      phoneMasked: '5511*******21',
      lastStatusReason: null,
      connectedAt: T0,
      disconnectedAt: null,
    });
  });

  it('a loop of `connecting` keeps the first disconnect time and the pairing', () => {
    const first = nextSenderState(CONNECTED, { state: 'connecting' }, later(1_000));
    const second = nextSenderState(first, { state: 'connecting' }, later(60_000));
    expect(second).toMatchObject({
      status: 'connecting',
      connectedAt: T0,
      disconnectedAt: later(1_000),
    });
    const back = nextSenderState(second, { state: 'open', phone: null }, later(90_000));
    expect(back).toEqual(CONNECTED);
  });

  it.each([
    [401, 'disconnected'],
    [402, 'disconnected'],
    [403, 'banned'],
    [406, 'disconnected'],
    [null, 'disconnected'],
  ] as const)('close %s: the number is %s and needs a new pairing', (reason, status) => {
    expect(nextSenderState(CONNECTED, { state: 'close', reason }, later(5))).toMatchObject({
      status,
      lastStatusReason: reason,
      connectedAt: null,
      disconnectedAt: later(5),
    });
  });
});

describe('isReconnecting', () => {
  const down = nextSenderState(CONNECTED, { state: 'connecting' }, T0);

  it('is true for a paired number during the grace time only', () => {
    expect(isReconnecting(down, later(RECONNECT_GRACE_MS - 1))).toBe(true);
    expect(isReconnecting(down, later(RECONNECT_GRACE_MS))).toBe(false);
  });

  it('is false for a number that waits for its first pairing', () => {
    expect(isReconnecting(WAITING, T0)).toBe(false);
  });

  it.each([
    { state: 'open', phone: null },
    { state: 'connecting' },
    { state: 'close', reason: 401 },
  ] as const)('returns only the state fields of a full row for $state', (change) => {
    const row = {
      status: 'connected' as const,
      phoneMasked: null,
      lastStatusReason: null,
      connectedAt: new Date(0),
      disconnectedAt: null,
      updatedAt: new Date(0),
    };
    expect(nextSenderState(row, change, new Date(1))).not.toHaveProperty('updatedAt');
  });
});
