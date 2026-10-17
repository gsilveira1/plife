import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { withMinimumDuration } from './minimum-duration';

describe('withMinimumDuration (S8)', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it('waits for the floor when the work is fast', async () => {
    let done = false;
    const promise = withMinimumDuration(400, async () => 'value').then((value) => {
      done = true;
      return value;
    });
    await vi.advanceTimersByTimeAsync(399);
    expect(done).toBe(false);
    await vi.advanceTimersByTimeAsync(1);
    await expect(promise).resolves.toBe('value');
  });

  it('does not add a wait when the work is slower than the floor', async () => {
    const promise = withMinimumDuration(100, async () => {
      await new Promise((resolve) => setTimeout(resolve, 250));
      return 1;
    });
    await vi.advanceTimersByTimeAsync(250);
    await expect(promise).resolves.toBe(1);
  });

  it('waits for the floor also when the work fails, then gives the error', async () => {
    let settled = false;
    const promise = withMinimumDuration(400, async () => {
      throw new Error('boom');
    }).finally(() => {
      settled = true;
    });
    promise.catch(() => undefined);
    await vi.advanceTimersByTimeAsync(399);
    expect(settled).toBe(false);
    await vi.advanceTimersByTimeAsync(1);
    await expect(promise).rejects.toThrow('boom');
  });
});
