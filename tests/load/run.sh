#!/usr/bin/env bash
# Runs a k6 script with the grafana/k6 Docker image, so k6 need not be installed.
#
# Usage: tests/load/run.sh <script.js> [extra k6 args]
# Environment:
#   API_URL              Required. Base URL of the API (for example http://127.0.0.1:3000).
#   LOGIN_EMAIL, LOGIN_PASSWORD   Optional trainer account (smoke.js).
#   LINK_TOKEN, LINK_PIN          Client link for gym-peak.js and sync-burst.js.
#   K6_DOCKER_NETWORK    Docker network of the k6 container. Default: host (Linux).
#   K6_IMAGE             Default grafana/k6:1.8.2.
# Results go to tests/load/results/<script>-<timestamp>.json.
set -euo pipefail

HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
script="${1:-}"
if [[ -z "$script" ]]; then
  echo "run.sh: usage: run.sh <script.js> [k6 args]" >&2
  exit 2
fi
shift
if [[ ! -f "$HERE/$script" ]]; then
  echo "run.sh: script $HERE/$script not found" >&2
  exit 2
fi
: "${API_URL:?API_URL is not set}"

K6_IMAGE="${K6_IMAGE:-grafana/k6:1.8.2}"
K6_DOCKER_NETWORK="${K6_DOCKER_NETWORK:-host}"
mkdir -p "$HERE/results"
stamp="$(date -u +%Y%m%dT%H%M%SZ)"
summary="results/${script%.js}-${stamp}.json"

# The container runs as the current user so that the results file is not owned by root.
docker run --rm -i \
  --network "$K6_DOCKER_NETWORK" \
  --user "$(id -u):$(id -g)" \
  -v "$HERE:/scripts" \
  -w /scripts \
  -e API_URL \
  -e LOGIN_EMAIL -e LOGIN_PASSWORD \
  -e LINK_TOKEN -e LINK_PIN \
  -e K6_PROMETHEUS_RW_SERVER_URL -e SMOKE_DURATION \
  "$K6_IMAGE" run --summary-export "$summary" "$@" "/scripts/$script"

echo "run.sh: summary written to tests/load/$summary"
