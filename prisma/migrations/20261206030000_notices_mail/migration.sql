-- Notices plan, step 6 (docs/avisos-implementation-plan.md): the urgent notice e-mail. Additive migration.

-- ---------------------------------------------------------------------------
-- 1. users: the switch "Avisos urgentes por e-mail" of the account page. On by default.
-- ---------------------------------------------------------------------------
ALTER TABLE "users" ADD COLUMN "urgentNoticeEmail" BOOLEAN NOT NULL DEFAULT true;

-- ---------------------------------------------------------------------------
-- 2. notice_mail_log (tenant table): one row for each notice e-mail. The job `notices.mail` reads it to
--    send at most one e-mail of each user and type in 24 hours. No address and no client data (RC05).
--    Retention: 30 days (a follow-up adds the purge to `notices.purge`).
-- ---------------------------------------------------------------------------
CREATE TABLE "notice_mail_log" (
    "id" UUID NOT NULL,
    "tenantId" UUID NOT NULL,
    "userId" UUID NOT NULL,
    "type" "NoticeType" NOT NULL,
    "sentAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "notice_mail_log_pkey" PRIMARY KEY ("id")
);

-- The 24-hour check of one user and type.
CREATE INDEX "notice_mail_log_userId_type_sentAt_idx" ON "notice_mail_log"("userId", "type", "sentAt");
-- The retention purge.
CREATE INDEX "notice_mail_log_sentAt_idx" ON "notice_mail_log"("sentAt");

ALTER TABLE "notice_mail_log" ADD CONSTRAINT "notice_mail_log_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "tenants"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "notice_mail_log" ADD CONSTRAINT "notice_mail_log_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- ---------------------------------------------------------------------------
-- 3. Grants (as "notices").
-- ---------------------------------------------------------------------------
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE "notice_mail_log" TO personallife_app, personallife_admin;

-- ---------------------------------------------------------------------------
-- 4. Row level security: strict tenant table (security migration, section 3.2).
-- ---------------------------------------------------------------------------
ALTER TABLE "notice_mail_log" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "notice_mail_log" FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON "notice_mail_log"
  USING ("tenantId" = app_tenant_id()) WITH CHECK ("tenantId" = app_tenant_id());
