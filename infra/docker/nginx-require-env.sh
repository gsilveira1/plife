#!/bin/sh
# Stops the container when a required variable is missing or not valid.
# The nginx entrypoint runs this file before it renders the templates.
set -eu
# The CSP values can contain "*". Do not expand them as file names.
set -f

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

# The CSP origin variables go into the Content-Security-Policy header without quotes.
# Each variable holds zero or more origins, separated by spaces. An origin is
# https://<host>[:<port>] in lower case, with no path, no wildcard, no quote, and no ";".
# Only localhost, *.localhost (always loopback), and 127.0.0.1 can use http:// (local runs).
HOST_PATTERN='^[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)*(:[0-9]{1,5})?$'

is_origin() {
  case "$1" in
    http://localhost|http://localhost:*|http://*.localhost|http://*.localhost:*|http://127.0.0.1|http://127.0.0.1:*) rest=${1#http://} ;;
    https://*) rest=${1#https://} ;;
    *) return 1 ;;
  esac
  printf '%s\n' "$rest" | grep -Eq "$HOST_PATTERN"
}

check_origins() {
  name=$1
  value=$2
  for origin in $value; do
    if ! is_origin "$origin"; then
      echo "web: ${name} has an origin that is not valid: '${origin}' (value: '${value}')." >&2
      echo "web: use https://<host>[:<port>] in lower case, with no path, separated by spaces." >&2
      exit 1
    fi
  done
}

check_origins CSP_CONNECT_SRC "${CSP_CONNECT_SRC:-}"
check_origins CSP_MEDIA_SRC "${CSP_MEDIA_SRC:-}"
check_origins CSP_UPLOAD_SRC "${CSP_UPLOAD_SRC:-}"

# Production (review finding R-A1): the media comes from a CDN and the trainer uploads go to the raw
# bucket, both on other origins. An empty value blocks the videos, the offline cache, and the uploads.
if [ "${CSP_REQUIRE_MEDIA_ORIGINS:-false}" = "true" ]; then
  for name in CSP_MEDIA_SRC CSP_UPLOAD_SRC; do
    eval "value=\${${name}:-}"
    if [ -z "$value" ]; then
      echo "web: ${name} is empty, but CSP_REQUIRE_MEDIA_ORIGINS=true. Set the origin (see infra/fly/fly.web.toml)." >&2
      exit 1
    fi
  done
fi

echo "web: API_UPSTREAM=${API_UPSTREAM} NGINX_RESOLVER=${NGINX_RESOLVER:-127.0.0.11}"
echo "web: CSP_MEDIA_SRC=${CSP_MEDIA_SRC:-} CSP_UPLOAD_SRC=${CSP_UPLOAD_SRC:-} CSP_CONNECT_SRC=${CSP_CONNECT_SRC:-}"
