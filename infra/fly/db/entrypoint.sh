#!/usr/bin/env bash
# Entrypoint of the PersonalLife PostgreSQL image.
#
# 1. Checks the WAL-G secrets. In production (BACKUPS_REQUIRED=true) a missing secret stops the start.
# 2. Starts postgres_exporter and supercronic as the postgres user, in the background.
# 3. Hands over to the official entrypoint, which runs initdb on the first start
#    (and the role script in /docker-entrypoint-initdb.d) and then starts postgres
#    with archive_mode on.
#
# Any other command (for example `restore-test.sh`) runs directly.
set -euo pipefail

log() { echo "db-entrypoint: $*"; }

if [[ "${1:-}" != "postgres" ]]; then
  exec "$@"
fi

: "${POSTGRES_PASSWORD:?POSTGRES_PASSWORD is not set (fly secrets)}"
: "${APP_DB_PASSWORD:?APP_DB_PASSWORD is not set (fly secrets)}"
: "${ADMIN_DB_PASSWORD:?ADMIN_DB_PASSWORD is not set (fly secrets)}"

BACKUPS_REQUIRED="${BACKUPS_REQUIRED:-true}"
archive_args=()

# WAL-G target: WALG_S3_PREFIX (production) or WALG_FILE_PREFIX (local tests of the backup scripts).
WALG_TARGET="${WALG_S3_PREFIX:-${WALG_FILE_PREFIX:-}}"
if [[ -n "${WALG_S3_PREFIX:-}" ]]; then
  : "${AWS_ACCESS_KEY_ID:?AWS_ACCESS_KEY_ID is not set (fly secrets)}"
  : "${AWS_SECRET_ACCESS_KEY:?AWS_SECRET_ACCESS_KEY is not set (fly secrets)}"
  : "${AWS_ENDPOINT:?AWS_ENDPOINT is not set (fly secrets)}"
  : "${AWS_REGION:?AWS_REGION is not set (fly secrets)}"
fi
if [[ -n "$WALG_TARGET" ]]; then
  log "WAL-G archive to ${WALG_TARGET}"
  archive_args=(
    -c archive_mode=on
    -c "archive_command=wal-g wal-push %p"
    -c archive_timeout=60
    -c wal_level=replica
  )
else
  if [[ "$BACKUPS_REQUIRED" == "true" ]]; then
    log "WALG_S3_PREFIX is not set and BACKUPS_REQUIRED=true. Set the WAL-G secrets (infra/fly/README.md)." >&2
    exit 1
  fi
  log "WARNING: no WAL-G target. Starting WITHOUT WAL archive (preview or local only)."
  archive_args=(-c archive_mode=off)
fi

# postgres_exporter reads the database through the local socket as the superuser.
export DATA_SOURCE_URI="localhost:5432/${POSTGRES_DB:-postgres}?sslmode=disable"
export DATA_SOURCE_USER="${POSTGRES_USER:-postgres}"
export DATA_SOURCE_PASS="${POSTGRES_PASSWORD}"
(
  # Waits for the server, then exports metrics. If it stops, the log shows why.
  gosu postgres postgres_exporter \
    --web.listen-address=:9187 \
    --config.file=/etc/personallife/postgres_exporter_config.yml \
    --extend.query-path=/etc/personallife/postgres_exporter.yaml \
    --collector.stat_statements \
    --no-collector.stat_bgwriter 2>&1 | sed -u 's/^/postgres_exporter: /'
  log "postgres_exporter stopped" >&2
) &

if [[ -n "$WALG_TARGET" ]]; then
  (
    gosu postgres supercronic -passthrough-logs /etc/personallife/crontab 2>&1 | sed -u 's/^/supercronic: /'
    log "supercronic stopped" >&2
  ) &
else
  log "supercronic not started: no WAL-G configuration"
fi

exec docker-entrypoint.sh postgres \
  -c listen_addresses='*' \
  -c shared_preload_libraries=pg_stat_statements \
  -c "shared_buffers=${PG_SHARED_BUFFERS:-256MB}" \
  -c "max_connections=${PG_MAX_CONNECTIONS:-100}" \
  -c log_min_duration_statement=500 \
  -c log_checkpoints=on \
  -c log_lock_waits=on \
  -c password_encryption=scram-sha-256 \
  "${archive_args[@]}"
