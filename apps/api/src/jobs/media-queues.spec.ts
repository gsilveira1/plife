import { describe, expect, it, vi } from 'vitest';
import { MEDIA_PROCESS_EXPIRE_SECONDS, ensureMediaProcessQueues } from './media-queues';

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
          expireInSeconds: MEDIA_PROCESS_EXPIRE_SECONDS,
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
