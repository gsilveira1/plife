#!/usr/bin/env bash
# API fuzzing with Schemathesis from the OpenAPI document (section 11.1, exploratory support).
#
# Usage: tests/exploratory/fuzz/schemathesis.sh [extra schemathesis args]
# Environment:
#   API_URL        Required. Base URL of the API, for example https://personallife-api-staging.fly.dev
#   OPENAPI_PATH   Path of the OpenAPI document on the API. Default /openapi.json.
#                  Or OPENAPI_FILE: a local file (for example apps/api/openapi.json).
#   FUZZ_TOKEN     Optional. Access token of a trainer. Without it, only public routes get past the guard.
#   FUZZ_MAX_EXAMPLES  Examples for each operation. Default 50.
#   SCHEMATHESIS_IMAGE Default schemathesis/schemathesis:v4.31.1-trixie.
# The report goes to tests/exploratory/reports/schemathesis-<timestamp>.junit.xml
set -euo pipefail

: "${API_URL:?API_URL is not set}"
HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
REPORTS="$HERE/../reports"
IMAGE="${SCHEMATHESIS_IMAGE:-schemathesis/schemathesis:v4.31.1-trixie}"
MAX_EXAMPLES="${FUZZ_MAX_EXAMPLES:-50}"
stamp="$(date -u +%Y%m%dT%H%M%SZ)"
report="schemathesis-${stamp}.junit.xml"
mkdir -p "$REPORTS"

docker_args=(--rm -i --network "${FUZZ_DOCKER_NETWORK:-host}" --user "$(id -u):$(id -g)" -v "$REPORTS:/reports")
schema_arg=()
if [[ -n "${OPENAPI_FILE:-}" ]]; then
  if [[ ! -f "$OPENAPI_FILE" ]]; then
    echo "schemathesis: OPENAPI_FILE $OPENAPI_FILE not found" >&2
    exit 2
  fi
  docker_args+=(-v "$(cd "$(dirname "$OPENAPI_FILE")" && pwd)/$(basename "$OPENAPI_FILE"):/schema/openapi.json:ro")
  schema_arg=(/schema/openapi.json --url "$API_URL")
else
  schema_arg=("${API_URL}${OPENAPI_PATH:-/openapi.json}")
fi

auth_args=()
if [[ -n "${FUZZ_TOKEN:-}" ]]; then
  auth_args=(--header "Authorization: Bearer ${FUZZ_TOKEN}")
else
  echo "schemathesis: FUZZ_TOKEN is not set. Routes behind the guard will answer 401 (expected)."
fi

echo "schemathesis: fuzzing ${API_URL} with ${MAX_EXAMPLES} examples for each operation"
docker run "${docker_args[@]}" "$IMAGE" run "${schema_arg[@]}" \
  --checks all \
  --max-examples "$MAX_EXAMPLES" \
  --workers 2 \
  --request-timeout 10 \
  --report junit \
  --report-junit-path "/reports/${report}" \
  "${auth_args[@]}" \
  "$@"

echo "schemathesis: report written to tests/exploratory/reports/${report}"
