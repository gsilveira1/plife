-- jobs-runner (finding A6): the schema of pg-boss. The API role (`personallife_app`) has no CREATE privilege,
-- so the migration role owns the schema. The deploy step `db:jobs:install` (same role) then installs or
-- migrates the pg-boss tables in it and applies the grants again on all objects.
-- The pg-boss tables have no RLS: the job payloads hold only ids and windows, never personal data.
CREATE SCHEMA IF NOT EXISTS pgboss;
REVOKE ALL ON SCHEMA pgboss FROM PUBLIC;
GRANT USAGE ON SCHEMA pgboss TO personallife_app;

-- Objects that the migration role creates later in the schema (pg-boss install and upgrades) get the grants.
ALTER DEFAULT PRIVILEGES IN SCHEMA pgboss GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO personallife_app;
ALTER DEFAULT PRIVILEGES IN SCHEMA pgboss GRANT USAGE, SELECT ON SEQUENCES TO personallife_app;
ALTER DEFAULT PRIVILEGES IN SCHEMA pgboss GRANT EXECUTE ON FUNCTIONS TO personallife_app;
