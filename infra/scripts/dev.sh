#!/usr/bin/env bash
# Local development helper for PersonalLife.
#
# Usage: infra/scripts/dev.sh <command>
#   up       Build the images and start the full stack of docker-compose.dev.yml: db, pgbouncer, otel-collector,
#            mailpit, MinIO with its buckets, the migrations, and the API. The web runs on the host.
#            Add `--profile worker` (media worker), `--profile whatsapp` (Evolution API), or
#            `--profile optional` (redis) to start more services.
#            Add service names to start only these services and their dependencies.
#   down     Stop the stack. Add -v to remove the volumes (database, MinIO, Mailpit).
#   logs     Follow the logs of the stack.
#   migrate  Run the Prisma migrations and the pg-boss install with the admin role.
#   seed     Run the seed script of the API.
#   psql     Open psql as the superuser.
#   config   Print the resolved compose file.
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
COMPOSE_DIR="$ROOT_DIR/infra/compose"
ENV_FILE="$COMPOSE_DIR/.env"

if [[ ! -f "$ENV_FILE" ]]; then
  echo "dev.sh: $ENV_FILE not found. Copy infra/compose/.env.example to infra/compose/.env." >&2
  exit 1
fi

# shellcheck disable=SC1090
set -a; source "$ENV_FILE"; set +a

compose() {
  docker compose --env-file "$ENV_FILE" -f "$COMPOSE_DIR/docker-compose.dev.yml" "$@"
}

export_db_urls() {
  local host="${DB_HOST:-localhost}"
  export DATABASE_URL="postgresql://personallife_app:${APP_DB_PASSWORD}@${host}:${PGBOUNCER_PORT:-6432}/${POSTGRES_DB:-personallife}"
  export DATABASE_URL_MIGRATE="postgresql://personallife_admin:${ADMIN_DB_PASSWORD}@${host}:${DB_PORT:-5432}/${POSTGRES_DB:-personallife}"
  export DATABASE_URL_ADMIN="$DATABASE_URL_MIGRATE"
}

cmd="${1:-}"
shift || true

case "$cmd" in
  up)
    profiles=()
    up_args=()
    while (($# > 0)); do
      case "$1" in
        --profile)
          profiles+=(--profile "${2:?--profile requires a value}")
          shift 2
          ;;
        --profile=*)
          profiles+=("$1")
          shift
          ;;
        *)
          up_args+=("$1")
          shift
          ;;
      esac
    done
    compose "${profiles[@]}" up -d --build --wait --remove-orphans "${up_args[@]}"
    echo "dev.sh: stack is up. API on http://localhost:${API_PORT:-3000}, Postgres on ${DB_PORT:-5432}, PgBouncer on ${PGBOUNCER_PORT:-6432}, OTLP on ${OTEL_HTTP_PORT:-4318}, Mailpit on ${MAILPIT_UI_PORT:-8025}, MinIO on ${MINIO_PORT:-9000} (console ${MINIO_CONSOLE_PORT:-9001})."
    ;;
  down)
    compose --profile optional --profile worker --profile whatsapp down "$@"
    ;;
  logs)
    compose --profile optional --profile worker --profile whatsapp logs -f "$@"
    ;;
  migrate)
    export_db_urls
    (cd "$ROOT_DIR" && pnpm --filter @personallife/api db:migrate "$@")
    (cd "$ROOT_DIR" && pnpm --filter @personallife/api db:generate)
    # The pg-boss schema of the job runner (from the sources, so that no build is necessary).
    (cd "$ROOT_DIR" && pnpm --filter @personallife/api exec tsx src/scripts/install-jobs-schema.ts)
    ;;
  seed)
    export_db_urls
    (cd "$ROOT_DIR" && pnpm --filter "@personallife/prisma^..." build && pnpm --filter @personallife/api db:generate && pnpm --filter @personallife/api db:seed "$@")
    ;;
  generate)
    export_db_urls
    (cd "$ROOT_DIR" && pnpm --filter @personallife/api db:generate "$@")
    ;;
  psql)
    compose exec db psql -U postgres -d "${POSTGRES_DB:-personallife}" "$@"
    ;;
  config)
    compose config "$@"
    ;;
  *)
    echo "dev.sh: unknown command '${cmd}'. Use: up, down, logs, migrate, seed, psql, config." >&2
    exit 2
    ;;
esac
