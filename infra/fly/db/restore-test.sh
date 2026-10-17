#!/usr/bin/env bash
# Restore test (section 12.2, item 2): a backup without a tested restore does not count.
#
# Restores the latest WAL-G base backup into a temporary data directory, replays the WAL
# to the end of the archive, starts a second postgres on port 5433 (unix socket in /tmp),
# runs sanity checks, and removes everything.
#
# Where it runs:
#   On the Fly machine:  flyctl ssh console -a personallife-db -C "gosu postgres /usr/local/bin/restore-test.sh"
#   Locally:             docker run --rm --env-file walg.env personallife-db gosu postgres restore-test.sh
#
# Environment:
#   WALG_S3_PREFIX, AWS_*          WAL-G secrets (or WALG_FILE_PREFIX for a local test).
#   RESTORE_MIN_TENANTS            Minimum rows in `tenants` (default 1).
#   RESTORE_MAX_SESSION_AGE_HOURS  Fails when the latest `training_sessions` row is older than this (default: no check).
#   ALERT_WEBHOOK_URL              Optional. Receives a message on failure.
set -euo pipefail
export PGOPTIONS="-c client_min_messages=warning"

WALG_TARGET="${WALG_S3_PREFIX:-${WALG_FILE_PREFIX:-}}"
: "${WALG_TARGET:?WALG_S3_PREFIX (or WALG_FILE_PREFIX) is not set}"
DB_NAME="${POSTGRES_DB:-personallife}"
MIN_TENANTS="${RESTORE_MIN_TENANTS:-1}"
MAX_SESSION_AGE_HOURS="${RESTORE_MAX_SESSION_AGE_HOURS:-}"
PORT=5433
SOCKET_DIR=/tmp
started_at="$(date -u +%Y-%m-%dT%H:%M:%SZ)"
TMP_DIR="$(mktemp -d /var/lib/postgresql/restore-test.XXXXXX)"

log() { echo "restore-test: $*"; }

notify_failure() {
  log "FAILED: $1" >&2
  if [[ -n "${ALERT_WEBHOOK_URL:-}" ]]; then
    curl -fsS -m 10 -H 'Content-Type: application/json' \
      -d "{\"content\":\"[personallife-db] restore-test FAILED: $1\"}" "$ALERT_WEBHOOK_URL" \
      || log "could not post to ALERT_WEBHOOK_URL" >&2
  fi
}

record() {
  # Records into the main instance when it is reachable (not the case in a local run).
  if pg_isready -q -h /var/run/postgresql -p 5432 2>/dev/null; then
    psql -v ON_ERROR_STOP=1 -h /var/run/postgresql -p 5432 -d "$DB_NAME" -q \
      -c "CREATE TABLE IF NOT EXISTS ops.backup_runs (
            id bigserial PRIMARY KEY, kind text NOT NULL, status text NOT NULL, detail text,
            started_at timestamptz NOT NULL, finished_at timestamptz NOT NULL DEFAULT now())" \
      -c "INSERT INTO ops.backup_runs (kind, status, detail, started_at)
          VALUES ('restore-test', '$1', \$\$$2\$\$, '$started_at')" \
      || log "could not record the result in ops.backup_runs" >&2
  fi
}

cleanup() {
  if [[ -f "$TMP_DIR/postmaster.pid" ]]; then
    pg_ctl -D "$TMP_DIR" -m fast -w stop >/dev/null 2>&1 || true
  fi
  rm -rf "$TMP_DIR"
  log "temporary instance removed"
}

fail() {
  record failed "$1"
  notify_failure "$1"
  exit 1
}

trap cleanup EXIT

log "fetch LATEST base backup into $TMP_DIR"
wal-g backup-fetch "$TMP_DIR" LATEST
chmod 0700 "$TMP_DIR"

touch "$TMP_DIR/recovery.signal"
cat >> "$TMP_DIR/postgresql.auto.conf" <<CONF
restore_command = 'wal-g wal-fetch %f %p'
recovery_target_timeline = 'latest'
recovery_target_action = 'promote'
archive_mode = off
listen_addresses = ''
port = ${PORT}
unix_socket_directories = '${SOCKET_DIR}'
shared_buffers = '32MB'
# max_connections stays as on the primary: a lower value aborts the recovery.
hot_standby = on
CONF

log "start temporary instance on port ${PORT}"
pg_ctl -D "$TMP_DIR" -l "$TMP_DIR/restore-test.log" -w -t 600 start || {
  tail -50 "$TMP_DIR/restore-test.log" >&2
  fail "the temporary instance did not start"
}

q() { psql -X -q -t -A -h "$SOCKET_DIR" -p "$PORT" -d "$DB_NAME" -v ON_ERROR_STOP=1 -c "$1"; }

# Wait until recovery is complete (promote happened).
for _ in $(seq 1 120); do
  if [[ "$(q 'SELECT pg_is_in_recovery()')" == "f" ]]; then break; fi
  sleep 5
done
[[ "$(q 'SELECT pg_is_in_recovery()')" == "f" ]] || fail "recovery did not finish in 10 minutes"

tenants="$(q 'SELECT count(*) FROM tenants')"
latest_session="$(q 'SELECT coalesce(max("createdAt")::text, '"'"'none'"'"') FROM training_sessions')"
session_age_hours="$(q 'SELECT coalesce(extract(epoch FROM (now() - max("createdAt")))/3600, -1)::int FROM training_sessions')"
log "tenants=${tenants} latest_training_session=${latest_session} age_hours=${session_age_hours}"

if (( tenants < MIN_TENANTS )); then
  fail "tenants=${tenants} is below RESTORE_MIN_TENANTS=${MIN_TENANTS}"
fi
if [[ -n "$MAX_SESSION_AGE_HOURS" && "$session_age_hours" -ge 0 && "$session_age_hours" -gt "$MAX_SESSION_AGE_HOURS" ]]; then
  fail "latest training_sessions row is ${session_age_hours} h old (limit ${MAX_SESSION_AGE_HOURS} h)"
fi

record ok "tenants=${tenants} latest_training_session=${latest_session}"
log "OK"
