-- clients: LGPD anonymization marker (section 9). The anonymization script sets it once, after the
-- retention window of a soft-deleted client. No new table: the RLS policy of "clients" already applies.
ALTER TABLE "clients" ADD COLUMN "anonymizedAt" TIMESTAMP(3);

-- Candidates of the anonymization script: soft-deleted and not anonymized yet.
CREATE INDEX "clients_deletedAt_idx" ON "clients" ("deletedAt") WHERE "deletedAt" IS NOT NULL AND "anonymizedAt" IS NULL;
