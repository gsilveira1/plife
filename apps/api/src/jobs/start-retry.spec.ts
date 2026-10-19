import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { StartRetrier, startRetryDelayMs, stateOf } from './start-retry';
import type { StartFailure, StartOutcome, StartRetryPolicy } from './start-retry';

const refused = () => Object.assign(new Error('connect ECONNREFUSED'), { code: 'ECONNREFUSED' });
const POLICY: StartRetryPolicy = { retryLimit: 3, retryDelaySeconds: 2 };

function subject(start: () => Promise<void>, policy = POLICY) {
  const failures: StartFailure[] = [];
  const outcomes: StartOutcome[] = [];
  const retrier = new StartRetrier(policy, {
    start,
    onFailure: (_error, failure) => failures.push(failure),
    onOutcome: (outcome) => outcomes.push(outcome),
  });
  return { retrier, failures, outcomes };
}

describe('startRetryDelayMs', () => {
  it('doubles the delay for each new start, up to five minutes', () => {
    expect([1, 2, 3, 4].map((retry) => startRetryDelayMs(POLICY, retry))).toEqual([
      2000, 4000, 8000, 16000,
    ]);
    expect(startRetryDelayMs({ retryLimit: 20, retryDelaySeconds: 60 }, 10)).toBe(300_000);
  });

  it('gives the runner state of each outcome', () => {
    expect(stateOf('retrying')).toBe('starting');
    expect(stateOf('running')).toBe('running');
    expect(stateOf('failed')).toBe('failed');
  });
});

describe('StartRetrier (finding P2-A3)', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it('starts again after a transient error, with the backoff, and then runs', async () => {
    const start = vi
      .fn<() => Promise<void>>()
      .mockRejectedValueOnce(refused())
      .mockRejectedValueOnce(refused())
      .mockResolvedValue(undefined);
    const { retrier, failures, outcomes } = subject(start);
    await expect(retrier.begin()).resolves.toBe('retrying');
    await vi.advanceTimersByTimeAsync(1999);
    expect(start).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(1);
    expect(start).toHaveBeenCalledTimes(2);
    await vi.advanceTimersByTimeAsync(4000);
    expect(start).toHaveBeenCalledTimes(3);
    await expect(retrier.settled).resolves.toBe('running');
    expect(outcomes).toEqual(['retrying', 'retrying', 'running']);
    expect(failures).toEqual([
      { attempt: 1, retry: true, delayMs: 2000, exhausted: false },
      { attempt: 2, retry: true, delayMs: 4000, exhausted: false },
    ]);
  });

  it('stops after the retry limit and reports the end of the starts', async () => {
    const start = vi.fn<() => Promise<void>>().mockRejectedValue(refused());
    const { retrier, failures, outcomes } = subject(start);
    await retrier.begin();
    await vi.advanceTimersByTimeAsync(60_000);
    expect(start).toHaveBeenCalledTimes(4);
    await expect(retrier.settled).resolves.toBe('failed');
    expect(outcomes.at(-1)).toBe('failed');
    expect(failures.at(-1)).toEqual({ attempt: 4, retry: false, delayMs: 0, exhausted: true });
  });

  it('with untilStopped, reports the limit one time and continues at the longest delay', async () => {
    const start = vi
      .fn<() => Promise<void>>()
      .mockRejectedValueOnce(refused())
      .mockRejectedValueOnce(refused())
      .mockRejectedValueOnce(refused())
      .mockRejectedValueOnce(refused())
      .mockRejectedValueOnce(refused())
      .mockResolvedValue(undefined);
    const { retrier, failures, outcomes } = subject(start, { ...POLICY, untilStopped: true });
    await retrier.begin();
    await vi.advanceTimersByTimeAsync(2000 + 4000 + 8000 + 16_000 + 32_000);
    expect(start).toHaveBeenCalledTimes(6);
    expect(failures.map((f) => [f.attempt, f.retry, f.exhausted])).toEqual([
      [1, true, false],
      [2, true, false],
      [3, true, false],
      [4, true, true],
      [5, true, false],
    ]);
    await expect(retrier.settled).resolves.toBe('running');
    expect(outcomes.at(-1)).toBe('running');
  });

  it('does not start again after a permanent error', async () => {
    const start = vi.fn<() => Promise<void>>().mockRejectedValue(new Error('schema not installed'));
    const { retrier, failures } = subject(start);
    await expect(retrier.begin()).resolves.toBe('failed');
    await vi.advanceTimersByTimeAsync(60_000);
    expect(start).toHaveBeenCalledTimes(1);
    expect(failures).toEqual([{ attempt: 1, retry: false, delayMs: 0, exhausted: false }]);
  });

  it('cancels the next start on stop', async () => {
    const start = vi.fn<() => Promise<void>>().mockRejectedValue(refused());
    const { retrier, outcomes } = subject(start);
    await retrier.begin();
    await retrier.stop();
    await vi.advanceTimersByTimeAsync(60_000);
    expect(start).toHaveBeenCalledTimes(1);
    expect(retrier.isStopped).toBe(true);
    await expect(retrier.settled).resolves.toBe('failed');
    expect(outcomes).toEqual(['retrying']);
  });

  it('with a limit of 0, does not start again', async () => {
    const start = vi.fn<() => Promise<void>>().mockRejectedValue(refused());
    const { retrier, failures } = subject(start, { retryLimit: 0, retryDelaySeconds: 1 });
    await expect(retrier.begin()).resolves.toBe('failed');
    expect(failures[0]?.exhausted).toBe(true);
  });
});
