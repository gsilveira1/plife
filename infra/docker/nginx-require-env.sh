#!/bin/sh
# Stops the container when a required variable is missing.
# The nginx entrypoint runs this file before it renders the templates.
set -eu

if [ -z "${API_UPSTREAM:-}" ]; then
  echo "web: API_UPSTREAM is not set. Example: API_UPSTREAM=http://personallife-api.internal:3000" >&2
  exit 1
fi

case "$API_UPSTREAM" in
  http://*|https://*) ;;
  *)
    echo "web: API_UPSTREAM must start with http:// or https:// (value: ${API_UPSTREAM})" >&2
    exit 1
    ;;
esac

echo "web: API_UPSTREAM=${API_UPSTREAM} NGINX_RESOLVER=${NGINX_RESOLVER:-127.0.0.11}"
