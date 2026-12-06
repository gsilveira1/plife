import { NoticeType } from '@personallife/contracts';
import { describe, expect, it } from 'vitest';
import { jobIdOf } from '../jobs/job-definitions';
import {
  EMAIL_NOTICE_TYPES,
  NOTICE_MAIL_DELAY_SECONDS,
  noticeMailJobKeys,
  parseNoticeMailData,
  sendsNoticeEmail,
} from './notice-mail.rules';

const TENANT = '6f1c2e3a-5b7d-4c8e-9f0a-1b2c3d4e5f01';
const NOTICE = '6f1c2e3a-5b7d-4c8e-9f0a-1b2c3d4e5f02';
const USER = '6f1c2e3a-5b7d-4c8e-9f0a-1b2c3d4e5f03';

describe('the notice e-mail rule (notices plan, step 6)', () => {
  it('only OWN_NUMBER_DOWN and QUOTA_100 send an e-mail', () => {
    expect([...EMAIL_NOTICE_TYPES]).toEqual(['OWN_NUMBER_DOWN', 'QUOTA_100']);
    const senders = NoticeType.options.filter((type) => sendsNoticeEmail(type));
    expect(senders).toEqual(['OWN_NUMBER_DOWN', 'QUOTA_100']);
    expect(sendsNoticeEmail('MEDICAL_CLEARANCE')).toBe(false);
    expect(sendsNoticeEmail('QUOTA_80')).toBe(false);
  });

  it('the job starts 5 minutes after the notice', () => {
    expect(NOTICE_MAIL_DELAY_SECONDS).toBe(300);
  });

  it('the job keys come from the notice id: one job for each notice', () => {
    const keys = noticeMailJobKeys(NOTICE);
    expect(keys.singletonKey).toBe(`notices.mail:${NOTICE}`);
    expect(keys.id).toBe(jobIdOf(`notices.mail:${NOTICE}`));
    expect(noticeMailJobKeys(NOTICE)).toEqual(keys);
  });

  it('parses a payload of ids and an e-mail type only', () => {
    const data = { tenantId: TENANT, noticeId: NOTICE, userId: USER, type: 'QUOTA_100' };
    expect(parseNoticeMailData(data)).toEqual(data);
    expect(parseNoticeMailData({ ...data, extra: 'x' })).toEqual(data);
    expect(parseNoticeMailData({ ...data, type: 'QUOTA_80' })).toBeNull();
    expect(parseNoticeMailData({ ...data, userId: 'not-a-uuid' })).toBeNull();
    expect(parseNoticeMailData({ ...data, tenantId: undefined })).toBeNull();
    expect(parseNoticeMailData(null)).toBeNull();
    expect(parseNoticeMailData('x')).toBeNull();
  });
});
