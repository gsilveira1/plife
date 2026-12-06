import { describe, expect, it } from 'vitest';
import {
  openNoticeUpsertSql,
  resolveManyOpenNoticesSql,
  resolveOpenNoticesSql,
} from './notice-grouping';
import { ANAMNESIS, CLIENT, NOTICE, NOW, OWNER, TENANT } from './__tests__/fixtures';

const flat = (text: string) => text.replace(/\s+/g, ' ').trim();

const upsert = () =>
  openNoticeUpsertSql({
    id: NOTICE,
    tenantId: TENANT,
    userId: OWNER,
    type: 'ANAMNESIS_SUBMITTED',
    subject: { subjectKey: `anamnesis:${ANAMNESIS}`, clientId: CLIENT, anamnesisId: ANAMNESIS },
    now: NOW,
  });

describe('grouping rules of an open notice (section 4, one open notice for each type and subject)', () => {
  it('a new event on an open notice adds one occurrence, resets the read state, and moves updatedAt', () => {
    const text = flat(upsert().text);
    expect(text).toContain(
      'ON CONFLICT ("tenantId", "userId", "type", "subjectKey") WHERE "resolvedAt" IS NULL DO UPDATE SET',
    );
    expect(text).toContain('"occurrences" = "notices"."occurrences" + 1');
    expect(text).toContain('"readAt" = NULL');
    expect(text).toContain('"updatedAt" = EXCLUDED."updatedAt"');
  });

  it('a resolved notice is not in the conflict target, so the next event creates a new row', () => {
    // The conflict target is the partial index `notices_open_key` (WHERE "resolvedAt" IS NULL).
    expect(flat(upsert().text)).toMatch(/WHERE "resolvedAt" IS NULL DO UPDATE/);
  });

  it('a new row starts with one occurrence and tells the caller that it was created', () => {
    const sql = upsert();
    const text = flat(sql.text);
    expect(text).toContain('RETURNING "id" AS "noticeId", (xmax = 0) AS "created"');
    expect(sql.values).toEqual([
      NOTICE,
      TENANT,
      OWNER,
      'ANAMNESIS_SUBMITTED',
      `anamnesis:${ANAMNESIS}`,
      CLIENT,
      ANAMNESIS,
      null,
      NOW,
      NOW,
    ]);
  });

  it('keeps no text of the subject other than the key (RC05)', () => {
    const text = flat(upsert().text);
    expect(text).not.toMatch(/name|phone|email|token/i);
  });

  it('resolve closes only the open rows of the type and subject, for all recipients', () => {
    const sql = resolveOpenNoticesSql({
      tenantId: TENANT,
      type: 'MEDICAL_CLEARANCE',
      subjectKey: `anamnesis:${ANAMNESIS}`,
      now: NOW,
    });
    const text = flat(sql.text);
    expect(text).toContain('UPDATE "notices" SET "resolvedAt" = $1');
    expect(text).toContain('"resolvedAt" IS NULL');
    expect(text).not.toContain('"userId"');
    expect(sql.values).toEqual([NOW, TENANT, 'MEDICAL_CLEARANCE', `anamnesis:${ANAMNESIS}`]);
  });

  it('resolveMany closes the open rows of all the types and subjects in one statement', () => {
    const keys = [`anamnesis:${ANAMNESIS}`, `anamnesis:${NOTICE}`];
    const sql = resolveManyOpenNoticesSql({
      tenantId: TENANT,
      types: ['ANAMNESIS_SUBMITTED', 'MEDICAL_CLEARANCE'],
      subjectKeys: keys,
      now: NOW,
    });
    const text = flat(sql.text);
    expect(text).toContain('UPDATE "notices" SET "resolvedAt" = $1');
    expect(text).toContain('"type" = ANY($3::"NoticeType"[])');
    expect(text).toContain('"subjectKey" = ANY($4::text[])');
    expect(text).toContain('"resolvedAt" IS NULL');
    expect(text).not.toContain('"userId"');
    expect(sql.values).toEqual([NOW, TENANT, ['ANAMNESIS_SUBMITTED', 'MEDICAL_CLEARANCE'], keys]);
  });
});
