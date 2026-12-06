import type { NoticeType } from '@personallife/contracts';
import { Prisma } from '../generated/prisma/client';

/**
 * The object of a notice. `subjectKey` is the group key (section 4 of the notices plan), for example
 * `anamnesis:<id>`, `client:<id>`, `sender:<id>`, or `band:80:2026-12`. The ids are optional links for the
 * PWA. Do not put a name, phone, e-mail, or token in the key (RC05).
 */
export interface NoticeSubject {
  subjectKey: string;
  clientId?: string | null | undefined;
  anamnesisId?: string | null | undefined;
  senderId?: string | null | undefined;
}

export interface OpenNoticeInput {
  /** The id of the row when the statement creates it. An existing open row keeps its id. */
  id: string;
  tenantId: string;
  userId: string;
  type: NoticeType;
  subject: NoticeSubject;
  now: Date;
}

export interface ResolveNoticesInput {
  tenantId: string;
  type: NoticeType;
  subjectKey: string;
  now: Date;
}

export interface ResolveManyNoticesInput {
  tenantId: string;
  types: readonly NoticeType[];
  subjectKeys: readonly string[];
  now: Date;
}

/**
 * The grouping rules in one atomic statement. The conflict target is the partial unique index
 * `notices_open_key`, so:
 * - no open row: the statement inserts a row with one occurrence (`created` = true);
 * - an open row: the statement adds one occurrence, resets `readAt`, and moves `updatedAt` (`created` =
 *   false). The ids of the subject stay as they are;
 * - a resolved row is not in the index, so the next event inserts a new row.
 * Parallel events of one subject wait for each other on the index, and no event is lost.
 */
export function openNoticeUpsertSql(input: OpenNoticeInput): Prisma.Sql {
  const { subject } = input;
  return Prisma.sql`
    INSERT INTO "notices" (
      "id", "tenantId", "userId", "type", "subjectKey", "clientId", "anamnesisId", "senderId",
      "occurrences", "createdAt", "updatedAt"
    ) VALUES (
      ${input.id}::uuid, ${input.tenantId}::uuid, ${input.userId}::uuid, ${input.type}::"NoticeType",
      ${subject.subjectKey}, ${subject.clientId ?? null}::uuid, ${subject.anamnesisId ?? null}::uuid,
      ${subject.senderId ?? null}::uuid, 1, ${input.now}, ${input.now}
    )
    ON CONFLICT ("tenantId", "userId", "type", "subjectKey") WHERE "resolvedAt" IS NULL
    DO UPDATE SET
      "occurrences" = "notices"."occurrences" + 1,
      "readAt" = NULL,
      "updatedAt" = EXCLUDED."updatedAt"
    RETURNING "id" AS "noticeId", (xmax = 0) AS "created"`;
}

/** Closes the open rows of the type and subject, for all the recipients. `updatedAt` stays. */
export function resolveOpenNoticesSql(input: ResolveNoticesInput): Prisma.Sql {
  return Prisma.sql`
    UPDATE "notices" SET "resolvedAt" = ${input.now}
    WHERE "tenantId" = ${input.tenantId}::uuid AND "type" = ${input.type}::"NoticeType"
      AND "subjectKey" = ${input.subjectKey} AND "resolvedAt" IS NULL`;
}

/**
 * Closes the open rows of all the `types` and `subjectKeys` in one statement, for all the recipients.
 * Use it to resolve the notices of many subjects or of many types of one subject. `updatedAt` stays.
 */
export function resolveManyOpenNoticesSql(input: ResolveManyNoticesInput): Prisma.Sql {
  return Prisma.sql`
    UPDATE "notices" SET "resolvedAt" = ${input.now}
    WHERE "tenantId" = ${input.tenantId}::uuid AND "type" = ANY(${[...input.types]}::"NoticeType"[])
      AND "subjectKey" = ANY(${[...input.subjectKeys]}::text[]) AND "resolvedAt" IS NULL`;
}
