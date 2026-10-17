#!/usr/bin/env bash
# Pull request preview on Fly.io (section 12.1, "Preview por PR").
#
# Usage:
#   infra/scripts/preview.sh up <pr-number>     Create or update the three apps and seed the data.
#   infra/scripts/preview.sh down <pr-number>   Destroy the three apps.
#   infra/scripts/preview.sh url <pr-number>    Print the URL of the web app.
#
# Requires: flyctl, FLY_API_TOKEN, FLY_ORG (default "personal"). Run from the repository root.
# Apps: personallife-pr-<n>-db (ephemeral Postgres, no volume), -api, -web.
set -euo pipefail

cmd="${1:-}"
pr="${2:-}"
if [[ -z "$cmd" || -z "$pr" ]]; then
  echo "usage: $0 up|down|url <pr-number>" >&2
  exit 2
fi
if ! [[ "$pr" =~ ^[0-9]+$ ]]; then
  echo "preview: the PR number must be numeric (got '$pr')" >&2
  exit 2
fi

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
cd "$ROOT_DIR"

ORG="${FLY_ORG:-personal}"
REGION="${FLY_REGION:-gru}"
PREFIX="personallife-pr-${pr}"
DB_APP="${PREFIX}-db"
API_APP="${PREFIX}-api"
WEB_APP="${PREFIX}-web"

log() { echo "preview[pr-${pr}]: $*"; }

app_exists() { flyctl status --app "$1" >/dev/null 2>&1; }

ensure_app() {
  if app_exists "$1"; then
    log "app $1 exists"
  else
    log "create app $1"
    flyctl apps create "$1" --org "$ORG"
  fi
}

random_secret() { openssl rand -hex 24; }

case "$cmd" in
  url)
    echo "https://${WEB_APP}.fly.dev"
    ;;

  up)
    : "${FLY_API_TOKEN:?FLY_API_TOKEN is not set}"
    ensure_app "$DB_APP"
    ensure_app "$API_APP"
    ensure_app "$WEB_APP"

    pg_password="$(random_secret)"
    app_password="$(random_secret)"
    admin_password="$(random_secret)"
    seed_admin_password="Preview-$(random_secret)"

    log "deploy ephemeral database"
    flyctl secrets set --app "$DB_APP" --stage \
      "POSTGRES_PASSWORD=${pg_password}" \
      "APP_DB_PASSWORD=${app_password}" \
      "ADMIN_DB_PASSWORD=${admin_password}"
    flyctl deploy . --app "$DB_APP" --config infra/fly/fly.db-preview.toml \
      --dockerfile infra/fly/db/Dockerfile --ha=false --regions "$REGION" --yes

    log "deploy api (the release command runs the migrations)"
    db_host="${DB_APP}.internal"
    flyctl secrets set --app "$API_APP" --stage \
      "DATABASE_URL=postgresql://personallife_app:${app_password}@${db_host}:5432/personallife" \
      "DATABASE_URL_MIGRATE=postgresql://personallife_admin:${admin_password}@${db_host}:5432/personallife" \
      "DATABASE_URL_ADMIN=postgresql://personallife_admin:${admin_password}@${db_host}:5432/personallife" \
      "JWT_ACCESS_SECRET=$(random_secret)" \
      "JWT_LINK_SECRET=$(random_secret)" \
      "ENCRYPTION_MASTER_KEY=$(random_secret)" \
      "SEED_ADMIN_EMAIL=admin@preview.personallife.test" \
      "SEED_ADMIN_PASSWORD=${seed_admin_password}"
    flyctl deploy . --app "$API_APP" --config infra/fly/fly.api.toml \
      --dockerfile infra/docker/api.Dockerfile --ha=false --regions "$REGION" --yes \
      --env "PUBLIC_WEB_URL=https://${WEB_APP}.fly.dev" \
      --env "CORS_ALLOWED_ORIGINS=https://${WEB_APP}.fly.dev" \
      --env "OTEL_EXPORTER_OTLP_ENDPOINT=" \
      --env "OTEL_RESOURCE_ATTRIBUTES=deployment.environment=preview"

    log "seed the database"
    flyctl ssh console --app "$API_APP" -C "pnpm --filter @personallife/api db:seed"

    log "deploy web"
    flyctl deploy . --app "$WEB_APP" --config infra/fly/fly.web.toml \
      --dockerfile infra/docker/web.Dockerfile --ha=false --regions "$REGION" --yes \
      --env "API_UPSTREAM=http://${API_APP}.internal:3000"

    log "ready: https://${WEB_APP}.fly.dev (admin: admin@preview.personallife.test)"
    echo "PREVIEW_SEED_ADMIN_PASSWORD=${seed_admin_password}" >> "${GITHUB_ENV:-/dev/null}"
    ;;

  down)
    : "${FLY_API_TOKEN:?FLY_API_TOKEN is not set}"
    for app in "$WEB_APP" "$API_APP" "$DB_APP"; do
      if app_exists "$app"; then
        log "destroy $app"
        flyctl apps destroy "$app" --yes
      else
        log "app $app does not exist, nothing to destroy"
      fi
    done
    ;;

  *)
    echo "preview: unknown command '$cmd'. Use up, down or url." >&2
    exit 2
    ;;
esac
