import { EventEmitter } from 'node:events';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createPgBossMediaJobSender } from './media-job-sender';

/** A pg-boss double: an event emitter with the methods that the sender calls. */
class FakeBoss extends EventEmitter {
  listenersAtStart = -1;
  start = vi.fn(() => {
    this.listenersAtStart = this.listenerCount('error');
    return Promise.resolve(this);
  });
  stop = vi.fn(() => Promise.resolve());
  getQueue = vi.fn(() => Promise.resolve(null));
  send = vi.fn(() => Promise.resolve('job-1'));
}

const created: FakeBoss[] = [];

vi.mock('../../jobs/boss', () => ({
  createBoss: vi.fn(() => {
    const boss = new FakeBoss();
    created.push(boss);
    return boss;
  }),
}));

function connectionError(): Error {
  return Object.assign(new Error('terminating connection due to administrator command'), {
    code: '57P01',
  });
}

describe('createPgBossMediaJobSender', () => {
  beforeEach(() => {
    created.length = 0;
  });

  it('logs a pg-boss client error and does not throw it (no uncaught exception)', async () => {
    const logger = { error: vi.fn() };
    await createPgBossMediaJobSender('postgresql://app@db/app', logger);
    const boss = created[0]!;

    // An EventEmitter without an `error` listener throws the error: Node then stops the process.
    expect(() => boss.emit('error', connectionError())).not.toThrow();
    expect(logger.error).toHaveBeenCalledWith(
      { errorName: 'Error', errorCodes: ['57P01'] },
      'media job sender client error',
    );
  });

  it('attaches the error listener before the start, so a start error is also logged', async () => {
    const logger = { error: vi.fn() };
    await createPgBossMediaJobSender('postgresql://app@db/app', logger);
    const boss = created[0]!;

    expect(boss.start).toHaveBeenCalledTimes(1);
    expect(boss.listenersAtStart).toBe(1);
  });
});
