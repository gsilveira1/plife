#!/bin/sh
# P2-S5 (patch 2, wave C): stops the Mailpit container when a credential is missing or not valid.
# Mailpit v1.31 starts with no UI auth and no SMTP auth when MP_UI_AUTH and MP_SMTP_AUTH are not set, and
# it has no option that requires them. The image runs this file as its entrypoint, then starts Mailpit
# with the same arguments. The messages never show a credential.
#
#   MP_UI_AUTH    <user>:<password> of the web UI and the API of Mailpit (basic auth).
#   MP_SMTP_AUTH  <user>:<password> that the API sends in MAIL_SMTP_URL.
#   Mailpit accepts more than one pair, separated by spaces. Each password has 16 or more characters.
set -eu
# A credential can contain "*". Do not expand it as a file name.
set -f

# The Mailpit binary of the image. The tests of tests/infra use a fake binary.
MAILPIT_BIN="${MAILPIT_BIN:-/mailpit}"
MIN_PASSWORD_LENGTH=16

check_credentials() {
  name=$1
  value=$2
  if [ -z "$value" ]; then
    echo "mailpit: ${name} is not set. Set it with flyctl secrets set (infra/fly/README.md, section 9)." >&2
    exit 1
  fi
  for pair in $value; do
    user=${pair%%:*}
    password=${pair#*:}
    if [ "$user" = "$pair" ] || [ -z "$user" ] || [ "${#password}" -lt "$MIN_PASSWORD_LENGTH" ]; then
      echo "mailpit: ${name} must be <user>:<password>, with a password of ${MIN_PASSWORD_LENGTH} or more characters." >&2
      exit 1
    fi
  done
}

check_credentials MP_UI_AUTH "${MP_UI_AUTH:-}"
check_credentials MP_SMTP_AUTH "${MP_SMTP_AUTH:-}"

echo "mailpit: the UI auth and the SMTP auth are set"
exec "$MAILPIT_BIN" "$@"
