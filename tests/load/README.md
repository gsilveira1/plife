# Load tests (k6)

k6 scenarios of section 11.1. `run.sh` runs them with the `grafana/k6` Docker image, so k6 need not be installed.

| Script          | What it does                                                                                                               | When                                               |
| --------------- | -------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------- |
| `smoke.js`      | Health and login with 5 VUs for one minute. p95 < 300 ms, errors < 1 %.                                                    | Every merge to `main`, against staging.            |
| `gym-peak.js`   | 18 h to 20 h: ramp of link unlocks, constant sheet reads, bursts of `POST /link/sessions/:id/sets` with `Idempotency-Key`. | Every night and before a release, against staging. |
| `sync-burst.js` | Many PWAs flush their outbox at the same time. The same batch is sent twice: the replay must return the same ids.          | Every night.                                       |

## Run

```
API_URL=https://personallife-api-staging.fly.dev pnpm test:load                # smoke
API_URL=... LINK_TOKEN=... LINK_PIN=123456 pnpm --filter @personallife/tests-load test:gym-peak
API_URL=... LINK_TOKEN=... LINK_PIN=123456 pnpm --filter @personallife/tests-load test:sync-burst
```

`run.sh` writes a summary to `tests/load/results/<script>-<timestamp>.json`. Set `K6_DOCKER_NETWORK` when the API is not on the host network (default `host`).

## Open items for wave 2

- `gym-peak.js` and `sync-burst.js` use one client link. Add a CSV of links (`SharedArray`) so that many clients and the PIN lock are exercised.
- The body of a set (`exerciseId`, `setNumber`, `reps`, `weightKg`) must follow `LogSetRequest` in `@personallife/contracts` when the module exists.
