# End-to-end tests (Playwright)

Browser tests against a deployed web app. They never mock the network.

- Projects: `chromium-mobile` (Pixel 7), `webkit-mobile` (iPhone 14, to simulate an iPhone), `desktop`.
- `tests/auth.setup.ts` is the placeholder of the trainer session (wave 2).
- `tests/smoke.spec.ts` has the `@smoke` tests: landing, `/login`, `/l/invalid-token`, and an axe check.
- Base URL: `E2E_BASE_URL`. Without it the suite prints a skip message and exits with 0.

## Run

```
pnpm --filter @personallife/tests-e2e install:browsers   # once
E2E_BASE_URL=http://127.0.0.1:4321 pnpm test:e2e
E2E_BASE_URL=https://personallife-pr-12-web.fly.dev pnpm --filter @personallife/tests-e2e test:smoke
```

CI runs `test:smoke` against the preview app of the pull request, and the full suite against staging after a merge to `main`.
