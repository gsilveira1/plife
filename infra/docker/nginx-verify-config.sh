#!/bin/sh
# Runs after the template step of the nginx entrypoint (20-envsubst-on-templates.sh).
# That step logs an error and continues when it cannot write the rendered file.
# This script stops the container in that case, so that the failure is not silent.
set -eu

if [ ! -s /etc/nginx/conf.d/default.conf ]; then
  echo "web: /etc/nginx/conf.d/default.conf was not rendered. Is /etc/nginx/conf.d writable by uid 101?" >&2
  exit 1
fi

if ! nginx -t; then
  echo "web: the rendered nginx configuration is not valid." >&2
  exit 1
fi

echo "web: nginx configuration rendered and valid"
