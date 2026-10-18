-- Patch 1: media of the exercises (architecture v1.3, sections 8.3 and 15.3). Expand phase (section 15.8,
-- step 1): "exercises"."mediaUrl" stays. A later migration removes it.

-- ---------------------------------------------------------------------------
-- 1. Enumerations
-- ---------------------------------------------------------------------------
-- RepDB uses the force type `dynamic` (section 8.3).
ALTER TYPE "ExerciseForce" ADD VALUE IF NOT EXISTS 'DYNAMIC';

CREATE TYPE "MediaKind" AS ENUM ('IMAGE', 'VIDEO', 'YOUTUBE');

CREATE TYPE "MediaStatus" AS ENUM ('PENDING', 'PROCESSING', 'READY', 'FAILED');

-- ---------------------------------------------------------------------------
-- 2. New columns of "exercises" (RepDB data, section 8.3). Additive, with defaults for the existing rows.
-- ---------------------------------------------------------------------------
ALTER TABLE "exercises"
  ADD COLUMN "nameEn" TEXT,
  ADD COLUMN "tips" TEXT[] DEFAULT ARRAY[]::TEXT[],
  ADD COLUMN "tags" TEXT[] DEFAULT ARRAY[]::TEXT[],
  ADD COLUMN "met" DECIMAL(5,2),
  ADD COLUMN "isUnilateral" BOOLEAN NOT NULL DEFAULT false;

-- ---------------------------------------------------------------------------
-- 3. exercise_media (RN36 to RN42). "tenantId" NULL = platform media.
-- ---------------------------------------------------------------------------
CREATE TABLE "exercise_media" (
    "id" UUID NOT NULL,
    "tenantId" UUID,
    "exerciseId" UUID NOT NULL,
    "kind" "MediaKind" NOT NULL,
    "status" "MediaStatus" NOT NULL DEFAULT 'PENDING',
    "position" INTEGER NOT NULL,
    "rawKey" TEXT,
    "sha256" TEXT,
    "variants" JSONB,
    "bytes" INTEGER NOT NULL DEFAULT 0,
    "durationSec" INTEGER,
    "youtubeId" TEXT,
    "caption" TEXT,
    "source" TEXT,
    "license" TEXT,
    "sourceCommit" TEXT,
    "attribution" TEXT,
    "failReason" TEXT,
    "createdById" UUID,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "processedAt" TIMESTAMP(3),
    "deletedAt" TIMESTAMP(3),

    CONSTRAINT "exercise_media_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "exercise_media_position_check" CHECK ("position" >= 0),
    CONSTRAINT "exercise_media_bytes_check" CHECK ("bytes" >= 0),
    -- A YOUTUBE item has a video id, and only a YOUTUBE item has one.
    CONSTRAINT "exercise_media_youtube_check" CHECK (("kind" = 'YOUTUBE') = ("youtubeId" IS NOT NULL))
);

-- Indexes that the schema declares.
-- The media of one exercise for one owner, in display order (RN38).
CREATE INDEX "exercise_media_exerciseId_tenantId_position_idx" ON "exercise_media"("exerciseId", "tenantId", "position");
-- The storage quota of one tenant: SUM("bytes") (section 15.3).
CREATE INDEX "exercise_media_tenantId_idx" ON "exercise_media"("tenantId");
-- The purge of the public objects checks that no other item uses the same content hash.
CREATE INDEX "exercise_media_sha256_idx" ON "exercise_media"("sha256");

-- Partial indexes for the worker sweeps (not in the schema, as "clients_deletedAt_idx").
-- Items that wait for the worker or that the worker did not finish.
CREATE INDEX "exercise_media_status_createdAt_idx" ON "exercise_media"("status", "createdAt")
  WHERE "status" IN ('PENDING', 'PROCESSING');
-- Soft-deleted items: their public objects are deleted 30 days later.
CREATE INDEX "exercise_media_deletedAt_idx" ON "exercise_media"("deletedAt") WHERE "deletedAt" IS NOT NULL;
-- Processed items with a raw original: the original is deleted 30 days later.
CREATE INDEX "exercise_media_processedAt_idx" ON "exercise_media"("processedAt") WHERE "rawKey" IS NOT NULL;

ALTER TABLE "exercise_media" ADD CONSTRAINT "exercise_media_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "tenants"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "exercise_media" ADD CONSTRAINT "exercise_media_exerciseId_fkey" FOREIGN KEY ("exerciseId") REFERENCES "exercises"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "exercise_media" ADD CONSTRAINT "exercise_media_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- ---------------------------------------------------------------------------
-- 4. Grants. The default privileges of the security migration cover a table of the migration role.
--    The explicit grant also covers a different migration role.
-- ---------------------------------------------------------------------------
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE "exercise_media" TO personallife_app, personallife_admin;

-- ---------------------------------------------------------------------------
-- 5. Row level security: the rule of "exercises" (security migration, section 3.2).
--    A tenant reads the platform rows and its own rows. The API role writes only rows of the current tenant.
--    Platform rows are written through the admin connection (`personallife_admin`, BYPASSRLS).
--    The media of tenant A on a platform exercise is not visible to tenant B.
-- ---------------------------------------------------------------------------
ALTER TABLE "exercise_media" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "exercise_media" FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation_select ON "exercise_media" FOR SELECT
  USING ("tenantId" IS NULL OR "tenantId" = app_tenant_id());
CREATE POLICY tenant_isolation_insert ON "exercise_media" FOR INSERT
  WITH CHECK ("tenantId" = app_tenant_id());
CREATE POLICY tenant_isolation_update ON "exercise_media" FOR UPDATE
  USING ("tenantId" = app_tenant_id()) WITH CHECK ("tenantId" = app_tenant_id());
CREATE POLICY tenant_isolation_delete ON "exercise_media" FOR DELETE
  USING ("tenantId" = app_tenant_id());

-- ---------------------------------------------------------------------------
-- 6. RN39: the existing system roles get `exercise-media:write`. Idempotent. On a new database the roles do
--    not exist yet, and the seed writes the permission.
-- ---------------------------------------------------------------------------
INSERT INTO "role_permissions" ("roleId", "permission")
SELECT "id", 'exercise-media:write'
FROM "roles"
WHERE "tenantId" IS NULL AND "system" = true AND "key" IN ('TENANT_OWNER', 'TRAINER')
ON CONFLICT DO NOTHING;
