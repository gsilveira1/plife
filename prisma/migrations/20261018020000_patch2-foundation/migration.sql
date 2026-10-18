-- Patch 2 (architecture v1.4): the RepDB body part (section 8.3), the service plans of the trainer
-- (section 16.1), and the sign-ups that wait for the e-mail confirmation (review S8, section 16.4).

-- ---------------------------------------------------------------------------
-- 1. Enumerations
-- ---------------------------------------------------------------------------
CREATE TYPE "BodyPart" AS ENUM (
  'CORE', 'FULL_BODY', 'BACK', 'CHEST', 'SHOULDERS', 'UPPER_ARMS', 'LOWER_ARMS', 'UPPER_LEGS', 'LOWER_LEGS'
);

CREATE TYPE "ServicePlanPeriod" AS ENUM ('MONTHLY', 'QUARTERLY', 'SEMIANNUAL', 'YEARLY');

-- ---------------------------------------------------------------------------
-- 2. exercises.bodyPart. Nullable: the tenant exercises and the old rows have no value. `pnpm db:seed`
--    writes it for the RepDB rows.
-- ---------------------------------------------------------------------------
ALTER TABLE "exercises" ADD COLUMN "bodyPart" "BodyPart";

-- ---------------------------------------------------------------------------
-- 3. pending_registrations (platform table, no tenantId, no RLS). Only the API writes it, before the
--    tenant exists. The scheduled purge deletes the expired rows (LGPD: e-mail and name).
-- ---------------------------------------------------------------------------
CREATE TABLE "pending_registrations" (
    "id" UUID NOT NULL,
    "email" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "passwordHash" TEXT NOT NULL,
    "tenantName" TEXT,
    "acceptedTermsVersion" TEXT NOT NULL,
    "tokenHash" TEXT,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "pending_registrations_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "pending_registrations_email_key" ON "pending_registrations"("email");
CREATE UNIQUE INDEX "pending_registrations_tokenHash_key" ON "pending_registrations"("tokenHash");
CREATE INDEX "pending_registrations_expiresAt_idx" ON "pending_registrations"("expiresAt");

-- ---------------------------------------------------------------------------
-- 4. service_plans and client_service_plans (tenant tables).
-- ---------------------------------------------------------------------------
CREATE TABLE "service_plans" (
    "id" UUID NOT NULL,
    "tenantId" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "description" TEXT,
    "priceCents" INTEGER NOT NULL,
    "period" "ServicePlanPeriod" NOT NULL,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "version" INTEGER NOT NULL DEFAULT 1,
    "createdById" UUID,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "service_plans_pkey" PRIMARY KEY ("id"),
    -- The same limit as `PriceCents` of contracts (R$ 100.000,00).
    CONSTRAINT "service_plans_priceCents_check" CHECK ("priceCents" >= 0 AND "priceCents" <= 10000000)
);

CREATE UNIQUE INDEX "service_plans_tenantId_name_key" ON "service_plans"("tenantId", "name");
CREATE INDEX "service_plans_tenantId_active_name_idx" ON "service_plans"("tenantId", "active", "name");

CREATE TABLE "client_service_plans" (
    "id" UUID NOT NULL,
    "tenantId" UUID NOT NULL,
    "clientId" UUID NOT NULL,
    "planId" UUID NOT NULL,
    "priceCents" INTEGER NOT NULL,
    "period" "ServicePlanPeriod" NOT NULL,
    "startsOn" DATE NOT NULL,
    "endsOn" DATE,
    "assignedById" UUID,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "client_service_plans_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "client_service_plans_priceCents_check" CHECK ("priceCents" >= 0 AND "priceCents" <= 10000000),
    CONSTRAINT "client_service_plans_dates_check" CHECK ("endsOn" IS NULL OR "endsOn" >= "startsOn")
);

CREATE INDEX "client_service_plans_tenantId_clientId_startsOn_idx" ON "client_service_plans"("tenantId", "clientId", "startsOn");
CREATE INDEX "client_service_plans_planId_idx" ON "client_service_plans"("planId");
-- One current plan for each client (not in the schema, as "clients_deletedAt_idx"). Two parallel
-- assignments cannot both win: the second insert fails with a unique violation (409 `CONFLICT`).
CREATE UNIQUE INDEX "client_service_plans_current_key" ON "client_service_plans"("clientId") WHERE "endsOn" IS NULL;

ALTER TABLE "service_plans" ADD CONSTRAINT "service_plans_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "tenants"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "service_plans" ADD CONSTRAINT "service_plans_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "client_service_plans" ADD CONSTRAINT "client_service_plans_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "tenants"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "client_service_plans" ADD CONSTRAINT "client_service_plans_clientId_fkey" FOREIGN KEY ("clientId") REFERENCES "clients"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "client_service_plans" ADD CONSTRAINT "client_service_plans_planId_fkey" FOREIGN KEY ("planId") REFERENCES "service_plans"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "client_service_plans" ADD CONSTRAINT "client_service_plans_assignedById_fkey" FOREIGN KEY ("assignedById") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- ---------------------------------------------------------------------------
-- 5. Grants. The default privileges of the security migration cover a table of the migration role.
--    The explicit grant also covers a different migration role.
-- ---------------------------------------------------------------------------
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE "pending_registrations", "service_plans", "client_service_plans"
  TO personallife_app, personallife_admin;

-- ---------------------------------------------------------------------------
-- 6. Row level security: strict tenant tables (security migration, section 3.2).
-- ---------------------------------------------------------------------------
ALTER TABLE "service_plans" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "service_plans" FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON "service_plans"
  USING ("tenantId" = app_tenant_id()) WITH CHECK ("tenantId" = app_tenant_id());

ALTER TABLE "client_service_plans" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "client_service_plans" FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON "client_service_plans"
  USING ("tenantId" = app_tenant_id()) WITH CHECK ("tenantId" = app_tenant_id());

-- ---------------------------------------------------------------------------
-- 7. The existing system roles get the new permissions. Idempotent. On a new database the roles do not
--    exist yet, and the seed writes the permissions.
-- ---------------------------------------------------------------------------
INSERT INTO "role_permissions" ("roleId", "permission")
SELECT r."id", p."permission"
FROM "roles" r
CROSS JOIN (VALUES ('service-plan:read'), ('service-plan:write')) AS p("permission")
WHERE r."tenantId" IS NULL AND r."system" = true AND r."key" IN ('TENANT_OWNER', 'TRAINER')
ON CONFLICT DO NOTHING;

INSERT INTO "role_permissions" ("roleId", "permission")
SELECT r."id", p."permission"
FROM "roles" r
CROSS JOIN (VALUES ('platform:jobs:read'), ('platform:jobs:manage')) AS p("permission")
WHERE r."tenantId" IS NULL AND r."system" = true AND r."key" = 'PLATFORM_ADMIN'
ON CONFLICT DO NOTHING;
