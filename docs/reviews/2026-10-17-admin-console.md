# Security review: admin console (slice `admin-console`)

Date: 2026-10-17. Reviewer: the Security Reviewer of the feature-development swarm.
Scope: `apps/api/src/admin/`, the two changes in `apps/api/src/auth/`, the impersonation flow of the PWA
(`apps/web/src/stores/authStore.ts`, `apps/web/src/features/admin/`), the dev seed admin, and the test harness.
References: architecture sections 1.1 (RN02, RN05, RN36, RN37), 5.1, 5.3, 7.4, 7.5, 9; OWASP Top 10 (2021).

## 1. Zero-trust checklist

| Rule                                | Status | Evidence                                                                                                                                                                                        |
| ----------------------------------- | ------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| MFA for platform users (RN05)       | OK     | Wave 1 refuses the login of a platform user without MFA (`MFA_REQUIRED`). The integration test creates a support user through the console and proves that the first login runs the MFA setup.   |
| Default deny                        | OK     | Every admin route has `@RequirePermission('platform:...')`. The authz matrix test and `admin-console.int.spec.ts` send a TRAINER token and an anonymous call to every admin route: 403 and 401. |
| Audit on every access               | OK     | Reads carry `@Audited(...)`. Writes with a reason write the row inside their transaction. Each request made with an access-with-reason token writes `admin.tenant.request` before the handler.  |
| `forPlatform()` only in `admin`     | OK     | `no-platform-leak.spec.ts` scans `src/` and fails when `forPlatform(` appears outside `src/admin` (and the definition). Inside the module only `platform-prisma.ts` calls it.                   |
| Impersonation lifetime              | OK     | 30 minutes. The JWT `exp` and the claim `expiresAt` are equal (finding F2). The authenticator refuses a claim without its audit row (tested with a forged token).                               |
| CSRF on cookies                     | OK     | The admin routes accept only the bearer token. The refresh cookie stays `httpOnly; SameSite=Lax; Path=/v1/auth` (wave 1). No admin route reads a cookie.                                        |
| Rate limits                         | OK     | The default throttle covers all routes. Access with reason, platform user creation, and the library import use the auth throttle (finding F6).                                                  |
| No personal data in logs (RC05)     | OK     | The admin logs carry ids, plans, versions, and counts only. The import logs the row index and the reason, never the content.                                                                    |
| Input validation                    | OK     | All bodies and queries are `nestjs-zod` DTOs from the contracts. Ids go through `ParseUUIDPipe`. The cursor accepts only a UUID shape.                                                          |
| Tenant rows stay out of the console | OK     | The library writes touch rows with `tenantId = null` only; a tenant exercise answers 404 (tested).                                                                                              |

## 2. OWASP Top 10 (2021)

| Category                            | Result                                                                                                                                                                                                                         |
| ----------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| A01 Broken access control           | Platform permissions on every route. The impersonation token carries only the TENANT_OWNER role of one tenant; it cannot open the console (tested: 403). Ownership policies of the tenant routes apply to it like to an owner. |
| A02 Cryptographic failures          | The tokens are RS256 JWTs. The dev seed stores the TOTP secret with AES-256-GCM and the master key, same layout as the API. The impersonation token lives in `sessionStorage` of one tab only.                                 |
| A03 Injection                       | Prisma parameterizes every query. The search strings go to `contains` filters. No raw SQL in the module.                                                                                                                       |
| A04 Insecure design                 | The audit row is written before the token is signed (RN05). The last PLATFORM_ADMIN cannot be removed (409). Versions of the platform template only grow.                                                                      |
| A05 Security misconfiguration       | The BYPASSRLS connection opens on first use. Without `DATABASE_URL_ADMIN` the API boots and the admin routes fail with a logged 500.                                                                                           |
| A06 Vulnerable components           | No new dependency. The BDD and E2E suites use a small RFC 6238 helper on `node:crypto`.                                                                                                                                        |
| A07 Authentication failures         | MFA enforced by wave 1. A membership removal revokes the refresh tokens of the user (finding F4).                                                                                                                              |
| A08 Integrity failures              | The import source URL is a configuration value (`EXERCISES_IMPORT_URL`), never a request value. The body size is capped (finding F7).                                                                                          |
| A09 Logging and monitoring failures | Audit rows for reads, writes, access, and each impersonated request. Logs with ids only.                                                                                                                                       |
| A10 SSRF                            | Not reachable: the only outbound call uses the configured URL.                                                                                                                                                                 |

## 3. Findings

| Id  | Severity | Finding                                                                                                                                                                                      | Status                                                                                                                                  |
| --- | -------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------- |
| F1  | High     | The test role `pl_admin` had no `BYPASSRLS`. The attribute is not inherited through `IN ROLE personallife_admin`. The console queries returned zero rows and the writes failed under RLS.    | Fixed: `test/int/global-setup.ts` creates the role with `BYPASSRLS`. Production uses `personallife_admin` itself (LOGIN, BYPASSRLS).    |
| F2  | High     | The impersonation token used the default 15-minute `exp` while the claim said 30 minutes.                                                                                                    | Fixed: `TokenService.signAccessToken` accepts a TTL; the admin passes 1800 s.                                                           |
| F3  | Medium   | `GET /v1/auth/me` during an impersonation described the platform session (no tenant, platform permissions). The PWA could not render the tenant area.                                        | Fixed: `AuthService.me` returns the tenant and the permissions of the impersonated session.                                             |
| F4  | Medium   | A removed platform membership did not end the sessions of the user.                                                                                                                          | Fixed: the service revokes the refresh tokens. The access token keeps the role for up to 15 minutes (accepted).                         |
| F5  | Medium   | No throttle on access with reason, user creation, and the import.                                                                                                                            | Fixed (F6 in the code): the auth throttle applies.                                                                                      |
| F6  | Low      | The import downloaded a body of any size.                                                                                                                                                    | Fixed: 20 MB cap on `content-length` and on the body.                                                                                   |
| F7  | Low      | `z.coerce.boolean()` in the frozen `ListExercisesQuery` reads `"false"` as `true`.                                                                                                           | Avoided: the admin query uses `z.stringbool()`. Reported to the orchestrator for the exercises slice.                                   |
| F8  | Low      | A request with an impersonation token that the guard refuses (403) gets no `admin.tenant.request` row: interceptors run after guards.                                                        | Open. The Problem Details filter logs the refusal with the request id. Recommendation: move the write into the authenticator in wave 3. |
| F9  | Info     | The free text `reason` of an admin is stored in the audit table. An admin can type personal data there.                                                                                      | Accepted: the audit table is not a log. The UI tells the admin that the reason is recorded.                                             |
| F10 | Info     | The PWA keeps the impersonation token in `sessionStorage` so that it survives the navigation to `/app`. The exposure equals the in-memory access token under XSS; CSP applies in production. | Accepted. The item is removed on leave, on refresh, and when expired.                                                                   |

## 4. Residual risks

- A platform admin with a valid access token keeps the console permissions for up to 15 minutes after the removal of the membership (F4).
- The audit rows of reads are written after the handler succeeds. A read that fails (404, 500) has no row; the request log has the request id.
