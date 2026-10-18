import { describe, expect, it, vi } from 'vitest';
import { configureMediaProcessQueue } from './boss';
import {
  DEFAULT_MEDIA_PROCESS_EXPIRE_SECONDS,
  MEDIA_PROCESS_TIMED_STEPS,
  ensureMediaProcessQueues,
  mediaProcessExpireSeconds,
} from './media-queues';

const RETRY = { retryLimit: 3, retryDelaySeconds: 30 };

describe('ensureMediaProcessQueues', () => {
  it('creates the dead-letter queue first, then the exclusive queue that uses it', async () => {
    const boss = { getQueue: vi.fn(async () => null), createQueue: vi.fn(async () => undefined) };
    await ensureMediaProcessQueues(boss as never, RETRY);
    expect(boss.createQueue.mock.calls).toEqual([
      ['media.process.dlq'],
      [
        'media.process',
        {
          policy: 'exclusive',
          retryLimit: 3,
          retryDelay: 30,
          retryBackoff: true,
          expireInSeconds: DEFAULT_MEDIA_PROCESS_EXPIRE_SECONDS,
          deadLetter: 'media.process.dlq',
        },
      ],
    ]);
  });

  it('never changes queues that exist (the media worker owns their options)', async () => {
    const boss = {
      getQueue: vi.fn(async (name: string) => ({ name })),
      createQueue: vi.fn(async () => undefined),
    };
    await ensureMediaProcessQueues(boss as never, RETRY);
    expect(boss.createQueue).not.toHaveBeenCalled();
  });
});

describe('the expiry of media.process (R-A9)', () => {
  it('is longer than all the timed steps of one run with the maximum time-out', () => {
    // MEDIA_PROCESS_TIMEOUT_SECONDS max 1800: one video run can last 5 x 1800 s plus the transfers.
    expect(mediaProcessExpireSeconds(1800)).toBeGreaterThan(MEDIA_PROCESS_TIMED_STEPS * 1800);
    expect(mediaProcessExpireSeconds(600)).toBeGreaterThan(MEDIA_PROCESS_TIMED_STEPS * 600);
  });

  it('keeps 15 minutes for the default time-out of 120 s', () => {
    expect(mediaProcessExpireSeconds(120)).toBe(15 * 60);
    expect(DEFAULT_MEDIA_PROCESS_EXPIRE_SECONDS).toBe(15 * 60);
  });

  it('is applied by the worker from its configured time-out', async () => {
    const boss = {
      getQueue: vi.fn(async (name: string) => ({ name })),
      createQueue: vi.fn(async () => undefined),
      updateQueue: vi.fn(async () => undefined),
    };
    await configureMediaProcessQueue(boss as never, RETRY, 600);
    expect(boss.updateQueue).toHaveBeenCalledWith(
      'media.process',
      expect.objectContaining({ expireInSeconds: mediaProcessExpireSeconds(600) }),
    );
    expect(mediaProcessExpireSeconds(600)).toBeGreaterThan(15 * 60);
  });
});
