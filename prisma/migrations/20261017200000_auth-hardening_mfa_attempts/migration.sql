-- users: MFA failure lock and TOTP replay protection (review finding S4). Additive: no data change.
-- The "users" table has no RLS (it is not a tenant table), and the table privileges cover the new columns.
ALTER TABLE "users"
  ADD COLUMN "failedMfaAttempts" INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN "mfaLockedUntil" TIMESTAMP(3),
  ADD COLUMN "mfaLastTimeStep" INTEGER;
