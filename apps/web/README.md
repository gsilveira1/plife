# @personallife/web

The PWA of PersonalLife: an Astro 7 static shell with three React islands. Section 6 of
`docs/arquitetura-crm-personal.md` is the source of the design.

## Surfaces

| URL                                                   | Page                                   | Island                                      | Bundle | Content                                                          |
| ----------------------------------------------------- | -------------------------------------- | ------------------------------------------- | ------ | ---------------------------------------------------------------- |
| `/app/*`                                              | `src/pages/app/[...route].astro`       | `src/islands/TrainerApp.tsx`                | own    | Trainer area. Requires a session.                                |
| `/admin/*`                                            | `src/pages/admin/[...route].astro`     | `src/islands/AdminApp.tsx`                  | own    | Platform console. Requires a platform membership (RN05).         |
| `/l/:token`                                           | `src/pages/l/[...token].astro`         | `src/islands/ClientApp.tsx`                 | own    | Client page: PIN, consent, workout or anamnesis. Works offline.  |
| `/`, `/login`, `/register`, `/reset-password`, `/404` | `src/pages/*.astro`                    | small islands                               | shared | Public pages.                                                    |
| `/confirm-registration?token=`                        | `src/pages/confirm-registration.astro` | `src/islands/ConfirmRegistrationIsland.tsx` | shared | Patch 2 (S8): the link of the sign-up e-mail. Opens the session. |

Each island boots the container (`src/app/boot.ts`): telemetry, theme, online events, the service
worker, and the outbox triggers. Each island wraps an error boundary, a `QueryClientProvider`, and a
router (`src/app/AppProviders.tsx`).

## Commands

```
pnpm dev        # dev server with the SPA fallback for /app/*, /admin/*, /l/*
pnpm build      # static build in dist/ with the service worker
pnpm preview
pnpm lint       # ESLint: shared config + react-hooks + jsx-a11y
pnpm typecheck  # astro check + tsc --noEmit
pnpm test       # Vitest + Testing Library + axe-core
```

Copy `.env.example` to `.env`. Only variables with the `PUBLIC_` prefix reach the browser.

## Layers

| Layer      | Path                                         | Notes                                                                                                                                                                                     |
| ---------- | -------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Tokens     | `src/styles/tokens.css`                      | HSL only. Areas change only `--hue-primary`. `tokens.test.ts` proves WCAG AA (>= 4.5:1) for every text/background pair, theme, and area.                                                  |
| Tailwind   | `src/styles/global.css`                      | Tailwind 4 through `@tailwindcss/postcss`. `@theme inline` maps the tokens to utilities. No custom CSS outside these two files.                                                           |
| i18n       | `src/i18n/pt-BR.ts`, `src/i18n/index.ts`     | `t(key, values)` with `{name}` interpolation. `no-english.test.ts` rejects English UI text in JSX.                                                                                        |
| HTTP       | `src/services/http.ts`                       | Fetch wrapper: RFC 9457 Problem Details, Bearer token, `Idempotency-Key`, `X-App-Version`, `traceparent`, one silent refresh on 401. Local stand-in for `@personallife/api-client`.       |
| Telemetry  | `src/services/telemetry.ts`                  | Events, errors with a reference, Web Vitals (LCP, CLS), OTLP/JSON export. Attribute allow-list (RC05). Local stand-in for `@personallife/telemetry`.                                      |
| Container  | `src/services/container.ts`                  | Composition root of an island. Tests build their own stores with the factories.                                                                                                           |
| Stores     | `src/stores/*`                               | Zustand factories with injected ports. `authStore` (token in memory), `linkSessionStore` (persisted by link token), `syncStore`, `uiStore`, `workoutSessionStore`, `anamnesisDraftStore`. |
| Offline    | `src/offline/db.ts`, `src/offline/outbox.ts` | Dexie schema (`outbox`, `cache`) and the ordered flush with idempotency keys.                                                                                                             |
| Components | `src/components/*`                           | Button, Input, PinInput, Toast, Modal, EmptyState, Skeleton, PageHeader, NavBar, OfflineBanner, UpdateAvailableBanner. Each has a Testing Library test and an axe check.                  |
| Routes     | `src/routes/*`                               | TanStack Router trees and pure guards (`guards.ts`).                                                                                                                                      |

## Offline

- Precache: every page and asset. The service worker uses `registerType: 'prompt'`; the app shows
  "Nova versão disponível" and the user decides when to reload.
- Runtime cache: `GET /v1/link/sheet` and `/v1/exercises*` are stale-while-revalidate; images and
  `/media/` are cache-first with 300 entries and 60 days.
- Navigation: there is no global fallback. Only `/l/<token>` falls back to the precached `/l` page, so
  the client page opens offline. The trainer and admin areas open offline only at a precached URL.
- Outbox: `enqueue` writes the mutation to IndexedDB with a client UUID and an idempotency key.
  `flush` sends in order. A network error stops the flush and keeps the entries. A 5xx, 408, or 429
  counts one attempt and stops. A different 4xx blocks the entry and shows it in the `OfflineBanner`
  with "Tentar novamente" and "Descartar registro". The flush runs on boot, on `online`, when the tab
  becomes visible, and on a Background Sync message from the service worker (`public/sw-extras.js`).

## Client page and the per-link manifest

The link token is the last path segment. The session of the link (30 days) is persisted in IndexedDB
keyed by the token, so the installed PWA does not ask the PIN again. After the unlock the island injects
`<link rel="manifest" href="${PUBLIC_API_URL}/v1/link/manifest.webmanifest">`. The browser fetches a
manifest without custom headers, so the service worker adds the `X-Link-Token` header from the URL of
the page (`public/sw-extras.js`). The API validates the token and answers the manifest with `start_url`
and `scope` on `/l/<token>` (section 6.4).

## Rewrites for the static host

`src/utils/spaFallback.ts` exports `DYNAMIC_ROUTES = ['/app/*', '/admin/*', '/l/*']`. The dev server
uses it. The infra agent builds the nginx rewrite list from it: each pattern maps to the `index.html`
of its base path.

## Decisions

- Tailwind 4 runs through `@tailwindcss/postcss`, not `@tailwindcss/vite`. Reason: the project rule
  keeps packages with "vite" in the name out of the Astro app, and the PostCSS path is proven with
  Astro 7 and Vite 8.
- The router is TanStack Router with code-based route trees. The trainer and admin islands use browser
  history with a basepath (`/app`, `/admin`). The client island uses memory history, so the browser URL
  stays on `/l/<token>` (the scope of the installed PWA).
- The primary color uses L 26% (light) and L 70% (dark). These values keep >= 4.5:1 against the
  foreground for every hue, so a new area can change only the hue.
- `virtual:pwa-register` is typed in `src/env.d.ts`, because `vite-plugin-pwa` is only a transitive
  dependency.

## Wave 2

Export a route tree from your feature and give it to the orchestrator; `createTrainerRouter` and
`createAdminRouter` accept extra routes. Put UI text in `src/i18n/pt-BR.ts`. Use the stores through
`src/app/hooks.ts`. Enqueue offline writes with `enqueue` from `src/offline/outbox.ts`.
