import { describe, expect, it, vi } from 'vitest';
import { EventJobs, JobsUnavailableError } from './event-jobs';
import type { EventJobDefinition } from './event-jobs';
import { ensureEventQueues, configureEventQueues } from './event-queues';
import { AUTH_MAIL_QUEUES } from './job-definitions';

const definition: EventJobDefinition = {
  type: 'auth.mail',
  queues: AUTH_MAIL_QUEUES,
  expireInSeconds: 300,
  handle: async () => ({}),
};

describe('EventJobs', () => {
  it('keeps one definition for each queue', () => {
    const registry = new EventJobs();
    registry.register(definition);
    expect(registry.definitions()).toEqual([definition]);
    expect(() => registry.register(definition)).toThrow(/already registered/);
  });

  it('sends only while a pg-boss client is attached', async () => {
    const registry = new EventJobs();
    await expect(registry.send('auth.mail', {}, { id: 'i', singletonKey: 'k' })).rejects.toThrow(
      JobsUnavailableError,
    );
    const send = vi.fn().mockResolvedValueOnce('id-1').mockResolvedValueOnce(null);
    registry.attach({ send } as never);
    expect(registry.available).toBe(true);
    await expect(
      registry.send('auth.mail', { a: 1 }, { id: 'i', singletonKey: 'k' }),
    ).resolves.toBe(true);
    await expect(
      registry.send('auth.mail', { a: 1 }, { id: 'i', singletonKey: 'k' }),
    ).resolves.toBe(false);
    expect(send).toHaveBeenCalledWith('auth.mail', { a: 1 }, { id: 'i', singletonKey: 'k' });
    registry.detach();
    expect(registry.available).toBe(false);
  });

  it('passes a start delay to pg-boss (notices plan, step 6)', async () => {
    const registry = new EventJobs();
    const send = vi.fn().mockResolvedValue('id-1');
    registry.attach({ send } as never);
    await registry.send('notices.mail', {}, { id: 'i', singletonKey: 'k', startAfter: 300 });
    expect(send).toHaveBeenCalledWith(
      'notices.mail',
      {},
      { id: 'i', singletonKey: 'k', startAfter: 300 },
    );
  });
});

describe('event queues', () => {
  const retry = { retryLimit: 3, retryDelaySeconds: 30 };

  function fakeBoss(existing: string[]) {
    const queues = new Set(existing);
    return {
      getQueue: vi.fn(async (name: string) => (queues.has(name) ? { name } : null)),
      createQueue: vi.fn(async (name: string) => void queues.add(name)),
      updateQueue: vi.fn(async () => undefined),
    };
  }

  it('creates the queue (policy exclusive) and its dead-letter queue when they do not exist', async () => {
    const boss = fakeBoss([]);
    await ensureEventQueues(boss as never, AUTH_MAIL_QUEUES, retry, 300);
    expect(boss.createQueue).toHaveBeenCalledWith('auth.mail.dlq');
    expect(boss.createQueue).toHaveBeenCalledWith('auth.mail', {
      policy: 'exclusive',
      retryLimit: 3,
      retryDelay: 30,
      retryBackoff: true,
      expireInSeconds: 300,
      deadLetter: 'auth.mail.dlq',
    });
  });

  it('the owner applies its retry options also to an existing queue', async () => {
    const boss = fakeBoss(['auth.mail', 'auth.mail.dlq']);
    await configureEventQueues(boss as never, AUTH_MAIL_QUEUES, retry, 300);
    expect(boss.createQueue).not.toHaveBeenCalled();
    expect(boss.updateQueue).toHaveBeenCalledWith('auth.mail', {
      retryLimit: 3,
      retryDelay: 30,
      retryBackoff: true,
      expireInSeconds: 300,
      deadLetter: 'auth.mail.dlq',
    });
  });
});
