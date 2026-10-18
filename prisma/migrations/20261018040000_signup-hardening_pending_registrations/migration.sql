-- Patch 2, wave C (bugfix/signup-hardening, HITL decision 2026-10-18).
-- 1. The sign-up form asks only for the name and the e-mail. The person chooses the password on the
--    confirmation page, so the pending row keeps no password hash. A pending row of an earlier version
--    loses its hash: the confirmation page asks for the password.
ALTER TABLE "pending_registrations" DROP COLUMN "passwordHash";

-- 2. P2-A5: the job writes a new token for each e-mail and keeps the hash of the earlier token, so that
--    the link of the earlier e-mail stays valid. Only SHA-256 hashes are stored.
ALTER TABLE "pending_registrations" ADD COLUMN "previousTokenHash" TEXT;
CREATE UNIQUE INDEX "pending_registrations_previousTokenHash_key" ON "pending_registrations"("previousTokenHash");
