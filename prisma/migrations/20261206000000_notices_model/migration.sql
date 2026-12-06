-- Notices plan, step 1 (docs/avisos-implementation-plan.md): the in-app notices of a tenant user.
-- A notice has no text, name, phone, e-mail, or token column (RC05). Additive migration.

-- ---------------------------------------------------------------------------
-- 1. Enumeration (section 4 of the notices plan). Keep identical to `NoticeType` in contracts.
-- ---------------------------------------------------------------------------
CREATE TYPE "NoticeType" AS ENUM (
  'ANAMNESIS_SUBMITTED', 'MEDICAL_CLEARANCE', 'ANAMNESIS_EXPIRED', 'MESSAGE_FAILED', 'CLIENT_REPLIED',
  'CLIENT_OPTED_OUT', 'OWN_NUMBER_DOWN', 'QUOTA_80', 'QUOTA_100'
);

-- ---------------------------------------------------------------------------
-- 2. notices (tenant table). `senderId` has no foreign key: the WhatsApp sender table does not exist yet.
-- ---------------------------------------------------------------------------
CREATE TABLE "notices" (
    "id" UUID NOT NULL,
    "tenantId" UUID NOT NULL,
    "userId" UUID NOT NULL,
    "type" "NoticeType" NOT NULL,
    "subjectKey" TEXT NOT NULL,
    "clientId" UUID,
    "anamnesisId" UUID,
    "senderId" UUID,
    "occurrences" INTEGER NOT NULL DEFAULT 1,
    "readAt" TIMESTAMP(3),
    "resolvedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "notices_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "notices_occurrences_check" CHECK ("occurrences" >= 1)
);

-- The unread count of one user.
CREATE INDEX "notices_userId_readAt_resolvedAt_idx" ON "notices"("userId", "readAt", "resolvedAt");
-- One open notice for each type and subject (not in the schema, as "client_service_plans_current_key").
-- Two parallel inserts cannot both win: the second insert fails with a unique violation.
CREATE UNIQUE INDEX "notices_open_key" ON "notices"("tenantId", "userId", "type", "subjectKey")
  WHERE "resolvedAt" IS NULL;

-- CASCADE: only a hard delete removes a client or an anamnesis. The LGPD anonymization keeps the client
-- row, so step 3 of the notices plan deletes the notices of the client.
ALTER TABLE "notices" ADD CONSTRAINT "notices_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "tenants"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "notices" ADD CONSTRAINT "notices_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "notices" ADD CONSTRAINT "notices_clientId_fkey" FOREIGN KEY ("clientId") REFERENCES "clients"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "notices" ADD CONSTRAINT "notices_anamnesisId_fkey" FOREIGN KEY ("anamnesisId") REFERENCES "anamneses"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- ---------------------------------------------------------------------------
-- 3. Grants. The default privileges of the security migration cover a table of the migration role.
--    The explicit grant also covers a different migration role.
-- ---------------------------------------------------------------------------
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE "notices" TO personallife_app, personallife_admin;

-- ---------------------------------------------------------------------------
-- 4. Row level security: strict tenant table (security migration, section 3.2).
-- ---------------------------------------------------------------------------
ALTER TABLE "notices" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "notices" FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON "notices"
  USING ("tenantId" = app_tenant_id()) WITH CHECK ("tenantId" = app_tenant_id());
