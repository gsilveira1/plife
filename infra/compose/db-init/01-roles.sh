#!/usr/bin/env bash
# Creates the database roles of PersonalLife on the first start of the container.
# The official postgres image runs this script only when the data directory is empty.
#
# Roles:
#   personallife_app    The API role. LOGIN, NOBYPASSRLS, not the owner of the tables.
#                       RLS policies apply to every query of this role (RC04).
#   personallife_admin  Owner of the database and the schema. Runs the migrations
#                       and serves the admin console. BYPASSRLS, because the admin
#                       console reads all tenants (each read is audited, RN05).
set -euo pipefail

: "${APP_DB_PASSWORD:?APP_DB_PASSWORD is not set}"
: "${ADMIN_DB_PASSWORD:?ADMIN_DB_PASSWORD is not set}"
: "${POSTGRES_DB:?POSTGRES_DB is not set}"
: "${POSTGRES_USER:?POSTGRES_USER is not set}"

echo "db-init: create roles personallife_app and personallife_admin in ${POSTGRES_DB}"

psql -v ON_ERROR_STOP=1 \
  --username "$POSTGRES_USER" \
  --dbname "$POSTGRES_DB" \
  --set app_password="$APP_DB_PASSWORD" \
  --set admin_password="$ADMIN_DB_PASSWORD" \
  --set db_name="$POSTGRES_DB" <<'SQL'
CREATE ROLE personallife_admin
  LOGIN
  NOSUPERUSER
  NOCREATEDB
  NOCREATEROLE
  BYPASSRLS
  PASSWORD :'admin_password';

CREATE ROLE personallife_app
  LOGIN
  NOSUPERUSER
  NOCREATEDB
  NOCREATEROLE
  NOBYPASSRLS
  PASSWORD :'app_password';

-- Extensions that need a superuser. The migrations must not create them.
CREATE EXTENSION IF NOT EXISTS pg_stat_statements;
CREATE EXTENSION IF NOT EXISTS pgcrypto;

ALTER DATABASE :"db_name" OWNER TO personallife_admin;
ALTER SCHEMA public OWNER TO personallife_admin;

GRANT CONNECT ON DATABASE :"db_name" TO personallife_app;
GRANT USAGE ON SCHEMA public TO personallife_app;

-- Tables that the migrations create later get these grants automatically.
ALTER DEFAULT PRIVILEGES FOR ROLE personallife_admin IN SCHEMA public
  GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO personallife_app;
ALTER DEFAULT PRIVILEGES FOR ROLE personallife_admin IN SCHEMA public
  GRANT USAGE, SELECT ON SEQUENCES TO personallife_app;
ALTER DEFAULT PRIVILEGES FOR ROLE personallife_admin IN SCHEMA public
  GRANT EXECUTE ON FUNCTIONS TO personallife_app;

-- The operations schema holds the backup status (infra/fly/db/backup.sh).
CREATE SCHEMA IF NOT EXISTS ops AUTHORIZATION personallife_admin;
SQL

echo "db-init: roles created"
