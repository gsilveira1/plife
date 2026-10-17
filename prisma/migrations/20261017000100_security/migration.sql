-- Security migration (architecture sections 5.1 and 8).
-- 1. Database roles: `personallife_app` (API, no BYPASSRLS) and `personallife_admin` (console, BYPASSRLS).
-- 2. Row level security on every table that has "tenantId".
-- 3. Partial unique indexes that Prisma cannot declare.
-- 4. `resolve_magic_link`: the only RLS-free lookup, used by `POST /v1/link/unlock` before the tenant is known.
--
-- The migration runs as the table owner. The API connects with a LOGIN role that is a member of
-- `personallife_app` (see apps/api/.env.example). PostgreSQL 16 makes the creator of a role a member of it,
-- so the owner can transfer the ownership of the function to `personallife_admin`.

-- ---------------------------------------------------------------------------
-- 1. Roles (idempotent)
-- ---------------------------------------------------------------------------
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'personallife_app') THEN
    CREATE ROLE personallife_app NOLOGIN NOBYPASSRLS NOSUPERUSER NOCREATEDB NOCREATEROLE;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'personallife_admin') THEN
    CREATE ROLE personallife_admin NOLOGIN BYPASSRLS NOSUPERUSER NOCREATEDB NOCREATEROLE;
  END IF;
END
$$;

GRANT USAGE ON SCHEMA public TO personallife_app, personallife_admin;
GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO personallife_app, personallife_admin;
GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO personallife_app, personallife_admin;
ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO personallife_app, personallife_admin;
ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT USAGE, SELECT ON SEQUENCES TO personallife_app, personallife_admin;
-- The migration history is not for the API.
-- The migration runner is a member of personallife_admin (compose, CI, Fly): it keeps its access to this table.
REVOKE ALL ON TABLE "_prisma_migrations" FROM personallife_app;

-- ---------------------------------------------------------------------------
-- 2. Helper functions. An empty or missing setting gives NULL, so a query without a tenant context sees zero rows.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION app_tenant_id() RETURNS uuid
LANGUAGE sql STABLE PARALLEL SAFE
AS $$ SELECT NULLIF(current_setting('app.tenant_id', true), '')::uuid $$;

CREATE OR REPLACE FUNCTION app_user_id() RETURNS uuid
LANGUAGE sql STABLE PARALLEL SAFE
AS $$ SELECT NULLIF(current_setting('app.user_id', true), '')::uuid $$;

GRANT EXECUTE ON FUNCTION app_tenant_id() TO personallife_app, personallife_admin;
GRANT EXECUTE ON FUNCTION app_user_id() TO personallife_app, personallife_admin;

-- ---------------------------------------------------------------------------
-- 3. Row level security
-- ---------------------------------------------------------------------------

-- 3.1 Strict tenant tables: "tenantId" is NOT NULL and must equal the context.
DO $$
DECLARE
  t text;
BEGIN
  FOREACH t IN ARRAY ARRAY[
    'clients',
    'consents',
    'client_modality_changes',
    'client_entitlements',
    'assessments',
    'skinfold_assessments',
    'posture_assessments',
    'anamneses',
    'workout_sheets',
    'workouts',
    'workout_exercises',
    'magic_links',
    'training_sessions',
    'set_logs',
    'tenant_data_keys'
  ] LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY', t);
    EXECUTE format(
      'CREATE POLICY tenant_isolation ON %I USING ("tenantId" = app_tenant_id()) WITH CHECK ("tenantId" = app_tenant_id())',
      t
    );
  END LOOP;
END
$$;

-- 3.2 Platform-or-tenant tables: rows with "tenantId" NULL belong to the platform and are readable by every tenant.
--     Writes are strict: the API role can only write rows of the current tenant.
DO $$
DECLARE
  t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['exercises', 'anamnesis_templates', 'roles'] LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY', t);
    EXECUTE format(
      'CREATE POLICY tenant_isolation_select ON %I FOR SELECT USING ("tenantId" IS NULL OR "tenantId" = app_tenant_id())',
      t
    );
    EXECUTE format('CREATE POLICY tenant_isolation_insert ON %I FOR INSERT WITH CHECK ("tenantId" = app_tenant_id())', t);
    EXECUTE format(
      'CREATE POLICY tenant_isolation_update ON %I FOR UPDATE USING ("tenantId" = app_tenant_id()) WITH CHECK ("tenantId" = app_tenant_id())',
      t
    );
    EXECUTE format('CREATE POLICY tenant_isolation_delete ON %I FOR DELETE USING ("tenantId" = app_tenant_id())', t);
  END LOOP;
END
$$;

-- 3.3 memberships: a user reads the own memberships through `app.user_id` (login, refresh, /auth/me).
--     Platform memberships ("tenantId" NULL) are written only through the admin connection.
ALTER TABLE "memberships" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "memberships" FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation_select ON "memberships" FOR SELECT
  USING ("tenantId" = app_tenant_id() OR "userId" = app_user_id());
CREATE POLICY tenant_isolation_insert ON "memberships" FOR INSERT
  WITH CHECK ("tenantId" = app_tenant_id());
CREATE POLICY tenant_isolation_update ON "memberships" FOR UPDATE
  USING ("tenantId" = app_tenant_id()) WITH CHECK ("tenantId" = app_tenant_id());
CREATE POLICY tenant_isolation_delete ON "memberships" FOR DELETE
  USING ("tenantId" = app_tenant_id());

-- 3.4 audit_logs: append only. A platform action (no tenant context) writes a row with "tenantId" NULL.
ALTER TABLE "audit_logs" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "audit_logs" FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation_select ON "audit_logs" FOR SELECT
  USING ("tenantId" IS NOT DISTINCT FROM app_tenant_id());
CREATE POLICY tenant_isolation_insert ON "audit_logs" FOR INSERT
  WITH CHECK ("tenantId" IS NOT DISTINCT FROM app_tenant_id());
CREATE POLICY tenant_isolation_update ON "audit_logs" FOR UPDATE USING (false);
CREATE POLICY tenant_isolation_delete ON "audit_logs" FOR DELETE USING (false);

-- 3.5 idempotency_keys: exact match of the context, NULL included (platform actors without a tenant).
ALTER TABLE "idempotency_keys" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "idempotency_keys" FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON "idempotency_keys"
  USING ("tenantId" IS NOT DISTINCT FROM app_tenant_id())
  WITH CHECK ("tenantId" IS NOT DISTINCT FROM app_tenant_id());

-- ---------------------------------------------------------------------------
-- 4. Partial unique indexes
-- ---------------------------------------------------------------------------
-- RN08: one ACTIVE sheet for each client.
CREATE UNIQUE INDEX one_active_sheet_per_client ON "workout_sheets" ("clientId") WHERE status = 'ACTIVE';
-- RN18: one valid CLIENT link for each client.
CREATE UNIQUE INDEX one_valid_client_link_per_client ON "magic_links" ("clientId") WHERE type = 'CLIENT' AND "revokedAt" IS NULL;
-- System roles and platform memberships have "tenantId" NULL; the regular unique index does not cover NULL.
CREATE UNIQUE INDEX roles_system_key_key ON "roles" ("key") WHERE "tenantId" IS NULL;
CREATE UNIQUE INDEX memberships_platform_user_role_key ON "memberships" ("userId", "roleId") WHERE "tenantId" IS NULL;

-- ---------------------------------------------------------------------------
-- 5. resolve_magic_link: maps a token hash to (link id, tenant id) without a tenant context.
--    SECURITY DEFINER, owned by `personallife_admin` (BYPASSRLS). It returns only two ids for an exact hash match.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION resolve_magic_link(p_token_hash text)
RETURNS TABLE (link_id uuid, tenant_id uuid)
LANGUAGE sql SECURITY DEFINER STABLE
SET search_path = pg_catalog, public
AS $$
  SELECT id, "tenantId" FROM public.magic_links WHERE "tokenHash" = p_token_hash
$$;
REVOKE ALL ON FUNCTION resolve_magic_link(text) FROM PUBLIC;
ALTER FUNCTION resolve_magic_link(text) OWNER TO personallife_admin;
GRANT EXECUTE ON FUNCTION resolve_magic_link(text) TO personallife_app;
