-- The WhatsApp number of a tenant on the Evolution API (map #1, issue #9). It replaces the BotCenter state in
-- `platform_config`. Additive migration.

-- ---------------------------------------------------------------------------
-- 1. Enumeration. Keep identical to `WhatsappInstanceStatus` in contracts.
-- ---------------------------------------------------------------------------
CREATE TYPE "WhatsappInstanceStatus" AS ENUM ('created', 'connecting', 'connected', 'disconnected', 'banned');

-- ---------------------------------------------------------------------------
-- 2. whatsapp_senders (tenant table). The token is encrypted with the tenant data key.
-- ---------------------------------------------------------------------------
CREATE TABLE "whatsapp_senders" (
    "id" UUID NOT NULL,
    "tenantId" UUID NOT NULL,
    "instanceName" UUID NOT NULL,
    "tokenCiphertext" BYTEA NOT NULL,
    "keyVersion" INTEGER NOT NULL,
    "status" "WhatsappInstanceStatus" NOT NULL DEFAULT 'created',
    "phoneMasked" TEXT,
    "lastStatusReason" INTEGER,
    "connectedAt" TIMESTAMP(3),
    "disconnectedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "whatsapp_senders_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "whatsapp_senders_tenantId_key" ON "whatsapp_senders"("tenantId");
CREATE UNIQUE INDEX "whatsapp_senders_instanceName_key" ON "whatsapp_senders"("instanceName");

ALTER TABLE "whatsapp_senders" ADD CONSTRAINT "whatsapp_senders_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "tenants"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- ---------------------------------------------------------------------------
-- 3. Grants. The explicit grant also covers a different migration role.
-- ---------------------------------------------------------------------------
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE "whatsapp_senders" TO personallife_app, personallife_admin;

-- ---------------------------------------------------------------------------
-- 4. Row level security: strict tenant table (security migration, section 3.2).
-- ---------------------------------------------------------------------------
ALTER TABLE "whatsapp_senders" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "whatsapp_senders" FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON "whatsapp_senders"
  USING ("tenantId" = app_tenant_id()) WITH CHECK ("tenantId" = app_tenant_id());

-- ---------------------------------------------------------------------------
-- 5. resolve_whatsapp_instance: maps an instance name to its tenant without a tenant context, for the
--    webhook. Same pattern as resolve_magic_link: it returns one id for an exact match.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION resolve_whatsapp_instance(p_instance_name uuid)
RETURNS uuid
LANGUAGE sql SECURITY DEFINER STABLE
SET search_path = pg_catalog, public
AS $$
  SELECT "tenantId" FROM public.whatsapp_senders WHERE "instanceName" = p_instance_name
$$;
REVOKE ALL ON FUNCTION resolve_whatsapp_instance(uuid) FROM PUBLIC;
ALTER FUNCTION resolve_whatsapp_instance(uuid) OWNER TO personallife_admin;
GRANT EXECUTE ON FUNCTION resolve_whatsapp_instance(uuid) TO personallife_app;
