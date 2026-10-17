-- idempotency_keys: 24 h expiry and a small replay body (finding S3/A7 of the MVP review).
-- Additive: one new column and one new index. The RLS policy of the table already applies.

ALTER TABLE "idempotency_keys" ADD COLUMN "expiresAt" TIMESTAMP(3);

-- The existing rows expire 24 hours after their request. The purge job deletes the rows that are older.
UPDATE "idempotency_keys" SET "expiresAt" = "createdAt" + INTERVAL '24 hours';

ALTER TABLE "idempotency_keys" ALTER COLUMN "expiresAt" SET NOT NULL;

-- The existing rows hold full response bodies (names, phones, link URLs). Keep only the top-level
-- string fields "id" and "...Id", as the interceptor stores them now. An array or a scalar becomes null.
UPDATE "idempotency_keys"
SET "response" = CASE
  WHEN jsonb_typeof("response") = 'object' THEN COALESCE(
    (
      SELECT jsonb_object_agg(field.key, field.value)
      FROM jsonb_each("response") AS field
      WHERE (field.key = 'id' OR field.key LIKE '%Id') AND jsonb_typeof(field.value) = 'string'
    ),
    '{}'::jsonb
  )
  ELSE 'null'::jsonb
END;

-- The purge job deletes the expired rows of one tenant (or of the platform) at a time.
CREATE INDEX "idempotency_keys_tenantId_expiresAt_idx" ON "idempotency_keys" ("tenantId", "expiresAt");
