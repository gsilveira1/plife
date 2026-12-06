import { describe, expect, it, vi } from 'vitest';
import { EventJobs, JobsUnavailableError } from '../jobs/event-jobs';
import { NOTICES_MAIL_QUEUES } from '../jobs/job-definitions';
import { EventJobsNoticeMailQueue, NoticeMailQueue, NoticeMailSender } from './notice-mail.queue';
import { noticeMailJobKeys } from './notice-mail.rules';
import type { NoticeMailJobData } from './notice-mail.rules';

const TENANT = '6f1c2e3a-5b7d-4c8e-9f0a-1b2c3d4e5f01';
const NOTICE = '6f1c2e3a-5b7d-4c8e-9f0a-1b2c3d4e5f02';
const USER = '6f1c2e3a-5b7d-4c8e-9f0a-1b2c3d4e5f03';

class FakeQueue extends NoticeMailQueue {
  readonly sent: NoticeMailJobData[] = [];
  error: Error | undefined;
  async enqueue(data: NoticeMailJobData): Promise<boolean> {
    if (this.error) throw this.error;
    this.sent.push(data);
    return true;
  }
}

describe('EventJobsNoticeMailQueue', () => {
  it('sends ids only, with the job keys of the notice and a start delay of 5 minutes', async () => {
    const eventJobs = new EventJobs();
    const send = vi.fn().mockResolvedValue('id-1');
    eventJobs.attach({ send } as never);
    const queue = new EventJobsNoticeMailQueue(eventJobs);
    const data = { tenantId: TENANT, noticeId: NOTICE, userId: USER, type: 'QUOTA_100' as const };
    await expect(queue.enqueue({ ...data, extra: 'x' } as NoticeMailJobData)).resolves.toBe(true);
    const keys = noticeMailJobKeys(NOTICE);
    expect(send).toHaveBeenCalledWith(NOTICES_MAIL_QUEUES.queue, data, {
      id: keys.id,
      singletonKey: keys.singletonKey,
      startAfter: 300,
    });
  });
});

describe('NoticeMailSender', () => {
  it('enqueues one job for each new notice of an e-mail type', async () => {
    const queue = new FakeQueue();
    const sender = new NoticeMailSender(queue);
    await sender.afterRaise(TENANT, 'OWN_NUMBER_DOWN', [
      { noticeId: NOTICE, userId: USER, created: true },
    ]);
    expect(queue.sent).toEqual([
      { tenantId: TENANT, noticeId: NOTICE, userId: USER, type: 'OWN_NUMBER_DOWN' },
    ]);
  });

  it('enqueues nothing for a new occurrence of an open notice', async () => {
    const queue = new FakeQueue();
    await new NoticeMailSender(queue).afterRaise(TENANT, 'QUOTA_100', [
      { noticeId: NOTICE, userId: USER, created: false },
    ]);
    expect(queue.sent).toEqual([]);
  });

  it.each(['QUOTA_80', 'MEDICAL_CLEARANCE', 'CLIENT_REPLIED'] as const)(
    'enqueues nothing for %s',
    async (type) => {
      const queue = new FakeQueue();
      await new NoticeMailSender(queue).afterRaise(TENANT, type, [
        { noticeId: NOTICE, userId: USER, created: true },
      ]);
      expect(queue.sent).toEqual([]);
    },
  );

  it('does not throw when the job runner is off (graceful degradation)', async () => {
    const queue = new FakeQueue();
    queue.error = new JobsUnavailableError();
    await expect(
      new NoticeMailSender(queue).afterRaise(TENANT, 'QUOTA_100', [
        { noticeId: NOTICE, userId: USER, created: true },
      ]),
    ).resolves.toBeUndefined();
    queue.error = new Error('connection lost');
    await expect(
      new NoticeMailSender(queue).afterRaise(TENANT, 'QUOTA_100', [
        { noticeId: NOTICE, userId: USER, created: true },
      ]),
    ).resolves.toBeUndefined();
  });
});
