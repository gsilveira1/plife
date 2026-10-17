#!/usr/bin/env bash
# Daily base backup with WAL-G (section 12.2, item 1).
# Runs as the postgres user from supercronic. Can also run by hand:
#   flyctl ssh console -a personallife-db -C "gosu postgres /usr/local/bin/backup.sh"
#
# Records the result in ops.backup_runs (read by postgres_exporter for the
# "backup age" alert) and posts to ALERT_WEBHOOK_URL on failure, when set.
set -euo pipefail
export PGOPTIONS="-c client_min_messages=warning"

: "${PGDATA:?PGDATA is not set}"
WALG_TARGET="${WALG_S3_PREFIX:-${WALG_FILE_PREFIX:-}}"
: "${WALG_TARGET:?WALG_S3_PREFIX (or WALG_FILE_PREFIX) is not set}"
RETAIN_FULL="${BACKUP_RETAIN_FULL:-7}"
DB_NAME="${POSTGRES_DB:-postgres}"
started_at="$(date -u +%Y-%m-%dT%H:%M:%SZ)"

log() { echo "backup: $*"; }

notify_failure() {
  local message="$1"
  log "FAILED: ${message}" >&2
  if [[ -n "${ALERT_WEBHOOK_URL:-}" ]]; then
    curl -fsS -m 10 -H 'Content-Type: application/json' \
      -d "{\"content\":\"[personallife-db] backup FAILED: ${message}\"}" \
      "$ALERT_WEBHOOK_URL" || log "could not post to ALERT_WEBHOOK_URL" >&2
  fi
}

record() {
  # $1 = status (ok|failed), $2 = detail
  psql -v ON_ERROR_STOP=1 -d "$DB_NAME" -q \
    -c "CREATE TABLE IF NOT EXISTS ops.backup_runs (
          id bigserial PRIMARY KEY,
          kind text NOT NULL,
          status text NOT NULL,
          detail text,
          started_at timestamptz NOT NULL,
          finished_at timestamptz NOT NULL DEFAULT now())" \
    -c "INSERT INTO ops.backup_runs (kind, status, detail, started_at)
        VALUES ('base-backup', '$1', \$\$$2\$\$, '$started_at')" \
    || log "could not record the result in ops.backup_runs" >&2
}

trap 'rc=$?; if [[ $rc -ne 0 ]]; then record failed "exit code $rc"; notify_failure "exit code $rc"; fi' ERR

log "base backup to ${WALG_TARGET} (retain ${RETAIN_FULL} full backups)"
wal-g backup-push "$PGDATA"
log "base backup done"

wal-g delete retain FULL "$RETAIN_FULL" --confirm
log "old backups removed"

latest="$(wal-g backup-list --json 2>/dev/null | tail -c 400 || true)"
record ok "${latest:-backup-list unavailable}"
log "recorded in ops.backup_runs"
