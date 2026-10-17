# API fuzzing (Schemathesis)

`schemathesis.sh` generates requests from the OpenAPI document and checks the answers: no 5xx, no response that violates the schema, no server that hangs. It runs with the `schemathesis/schemathesis` Docker image.

## Run

```
API_URL=https://personallife-api-staging.fly.dev tests/exploratory/fuzz/schemathesis.sh
API_URL=http://127.0.0.1:3000 OPENAPI_FILE=apps/api/openapi.json FUZZ_TOKEN=<access token> tests/exploratory/fuzz/schemathesis.sh
```

- Default schema: `${API_URL}/openapi.json`. The API must serve its OpenAPI document there, or set `OPENAPI_FILE`.
- `FUZZ_TOKEN`: an access token of a trainer on the target environment. With it, the fuzzer gets past the guard and exercises the business routes.
- The report is a JUnit file in `tests/exploratory/reports/`. The nightly workflow uploads it as an artifact.

## What to do with a finding

1. Reproduce the request with `curl` (the report has the request).
2. Open an issue with the operation, the request and the answer.
3. Write an integration test in `apps/api` that reproduces the failure. Then fix it.

## Why `--network host`

The script talks to a local API on the host by default. Set `FUZZ_DOCKER_NETWORK` to a Docker network when the API runs in Compose.
