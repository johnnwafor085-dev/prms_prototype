# Sprint 10 Quality, Security, and Deployment-Readiness Review

**Review date:** 2026-12-09
**Repository:** `nwankwolinus/prms_prototype`
**Branch:** `sprint10/quality-security-deployment-readiness`
**Base:** `main` at `4446b654f7eca1f411782fbdc44726847fa5e4aa`

## Executive result

Sprint 10 hardening is implemented and verified. The unit, lint, type-check,
build, and live Sprint 6–9 integration checks passed. No production deployment
or production database access was performed.

The code is suitable for review/merge, but a production deployment is **not
ready** until the deployment environment has a canonical `APP_ORIGIN`, a
random `JWT_SECRET` of at least 32 bytes, and Upstash Redis credentials. The
current local environment does not meet the first two configuration
requirements or have configured Upstash credentials.

## Defects reviewed and remediated

- **Deprecated Next.js entrypoint:** Next.js 16 documents `proxy.ts` as the
  replacement for `middleware.ts`. Authentication routing now uses `proxy.ts`
  with the existing matcher; the build recognizes it as the Proxy entrypoint.
- **Missing mutation-origin validation:** state-changing `/api` requests now
  require a matching HTTP(S) `Origin`, or `Referer` when `Origin` is absent.
  Production requests fail closed unless `APP_ORIGIN` is configured. The
  check supplements, and does not replace, route/service authentication and
  authorization.
- **Unvalidated login body:** the login route and auth service now share a
  strict Zod contract. Invalid email/password shapes and unknown properties
  are rejected before authentication. Inactive users and persisted users with
  an unsupported role are not issued a token.
- **Weak production JWT configuration:** signing and verification require at
  least 32 secret bytes when `NODE_ENV=production`. The current local secret
  does not meet that minimum; its value was not displayed.
- **Unvalidated database URI:** the Mongo connection helper now rejects
  missing, malformed, or non-MongoDB URI schemes with non-sensitive errors.
- **Seed-target risk:** the seed script no longer uses `MONGODB_URI`. It
  requires a separate seed URI, owner-approved exact-host allowlist, and
  matching host/database/environment confirmation arguments. The script was
  not run.
- **Protected-route omission:** `/api/clinical-encounters` is included in the
  Proxy protected-route prefixes. Existing route and service checks remain in
  place.
- **Reporting complexity:** `getManagementReport` was decomposed into
  authorization/data-loading and response-projection helpers without changing
  report fields, category permissions, default values, or currency
  reconciliation semantics.
- **Distributed API rate limits:** reusable Upstash Redis and Ratelimit
  instances are initialized at module scope using sliding windows. Login,
  authenticated API, and general API policies are centrally enforced in the
  Next.js Proxy. Production requires the explicit Upstash environment
  variables; missing configuration or Redis failures return a controlled
  `503`, without local-counter fallback.

The Sprint 8 five-role model and clinical-record permissions were not changed.
No billing transaction, allocation, revision, or lifecycle rules were altered.
The Sprint 9 live billing integration suite passed again after the reporting
refactor.

## Security and integrity notes

- `SameSite=Lax` remains enabled, with HttpOnly cookies and Secure cookies in
  production. Origin/Referer validation now covers state-changing API methods.
- Proxy checks are not treated as the only authorization boundary; server
  route handlers and services retain their existing current-user, active
  account, role, and ownership checks.
- The clinical encounter/history boundary was not broadened. Receptionists
  retain no clinical-record access.
- Authentication remains stateless. Clearing the cookie on logout does not
  revoke a copied token before its eight-hour expiry.
- Rate limiting uses a shared Upstash Redis database. Limits and Redis error
  handling are implemented, but deployment credentials still need to be
  supplied through the secret manager.
- `MONGODB_TEST_URI` was configured and its database name differed from
  `MONGODB_URI`. No connection string, username, or password was printed.
  All live integration tests used synthetic fixtures and their own cleanup.
- The local environment does not define `APP_ORIGIN`, and the JWT secret is
  shorter than 32 bytes. Production mutations/token operations will fail
  closed until valid deployment configuration is supplied.

## Distributed API rate limiting

The Proxy applies the following initial policies using Upstash Ratelimit's
sliding-window algorithm:

| Policy | Limit | Identifier |
| --- | --- | --- |
| Login | 5 requests per 15 minutes | Client IP |
| Authenticated protected APIs | 120 requests per minute | User ID from the verified JWT |
| General APIs | 300 requests per minute | Client IP |

Authenticated API calls consume both the user policy and general IP policy.
Login calls consume both the login and general IP policies. Each policy has a
separate Redis key prefix. Identifiers are SHA-256 hashed before being sent to
Upstash; local in-memory counters are disabled.

For Netlify production, client IP extraction accepts only a valid
`x-nf-client-connection-ip` value and only when `NETLIFY=true`. Netlify's
platform implementation sets this header from the remote connection address
([Netlify CLI header constant](https://github.com/netlify/cli/blob/main/src/lib/edge-functions/headers.ts),
[request header injection](https://github.com/netlify/cli/blob/main/src/lib/functions/server.ts)).
The [Netlify Functions API](https://docs.netlify.com/build/functions/api/#ip)
also exposes the client address as `context.ip`; Next.js Proxy receives a
`NextRequest`, so this implementation uses the platform-injected request
header. Arbitrary `X-Forwarded-For` values are never used in production. In
development/test only, the first valid forwarded address is accepted for
testing, with loopback fallback for local navigation.

When a policy rejects a request, the Proxy returns HTTP `429` with the PRMS
error envelope and `Retry-After`, `X-RateLimit-Limit`,
`X-RateLimit-Remaining`, and `X-RateLimit-Reset` headers. The reset header uses
the upstream timestamp in epoch milliseconds; `Retry-After` is the rounded-up
remaining number of seconds. Missing trusted production IP data, missing
production Upstash configuration, and Redis failures fail closed. Redis
enforcement failures return HTTP `503`; operational logs include only the
policy name or missing-IP condition and never credentials, user IDs, IPs, or
request contents.

For local development, provide an Upstash REST URL and token for a dedicated
development database in `.env.local` (copy `.env.example` first). Tests inject
mock limiter instances and do not require Upstash credentials or make network
requests. For Netlify, set `UPSTASH_REDIS_REST_URL` and
`UPSTASH_REDIS_REST_TOKEN` in the site's environment-variable configuration
for the required deploy contexts, and redeploy. Keep the token secret and do
not add live credentials to source control. The code and fail-closed behavior
are implemented; the project owner must provide the actual Upstash resource
and deployment credentials.

## Verification

| Command | Result |
| --- | --- |
| `npm run test:sprint10` | PASS — 19 tests |
| `npm test` | PASS — 70 tests |
| `npm run lint` | PASS |
| `npx tsc --noEmit` | PASS |
| `npm run build` | PASS with `NODE_OPTIONS=--max-old-space-size=4096` |
| `git diff --check` | PASS |
| `npm run test:sprint6:integration` | PASS — synthetic replica-set integration |
| `npm run test:sprint7:integration` | PASS — synthetic appointment/concurrency integration |
| `npm run test:sprint8:integration` | PASS — synthetic staff/pharmacy/lab integration |
| `npm run test:sprint9:integration` | PASS — synthetic billing/reconciliation integration |

The first production build attempt failed with a Node.js out-of-memory error
during TypeScript checking. It passed when rerun with a 4 GB Node heap. The
Sprint 6–9 integration results above are from the preceding Sprint 10
verification; live integration suites were not rerun for the rate-limit-only
change.

## Maintainability

Metrics were generated with `node scripts/extract-metrics.js`. The Sprint 8
baseline artifact is
[`metrics-extraction-2026-12-08T22-57-57-083Z.json`](../metrics/raw/metrics-extraction-2026-12-08T22-57-57-083Z.json);
the final artifact is
[`metrics-extraction-2026-12-09T10-25-10-036Z.json`](../metrics/raw/metrics-extraction-2026-12-09T10-25-10-036Z.json).

| Metric | Sprint 8 baseline | Sprint 10 final |
| --- | ---: | ---: |
| Functions | 811 | 835 |
| Total Cyclomatic Complexity | 2245 | 2324 |
| Average Cyclomatic Complexity | 2.7682 | 2.7832 |
| Maximum Cyclomatic Complexity | 19 | 19 |
| Functions with CC > 10 | 12 | 8 |
| Mean Halstead Volume | 438.3717 | 428.4859 |
| Mean Halstead Difficulty | 6.7758 | 6.7711 |
| Mean Halstead Effort | 8223.1608 | 7893.1050 |
| Mean Halstead Vocabulary | 26.7065 | 26.5150 |

The extractor scope is unchanged except for replacing `middleware.ts` with
`proxy.ts`; both runs include the same application directories and exclude
tests and scripts. The S8-to-S10 source growth adds 24 measured functions.
Four baseline functions above CC 10 no longer exceed the threshold: three
anonymous billing-service methods were reduced during Sprint 9, and
`getManagementReport` was reduced from CC 12 to CC 5 during Sprint 10.

The eight remaining high-CC functions are unchanged from the Sprint 8
baseline:

| Function | CC |
| --- | ---: |
| `DashboardPage` | 19 |
| `PatientDetailPage` | 16 |
| `updatePatient` | 14 |
| `getPageMeta` | 13 |
| `buildChangedFields` | 12 |
| Patient API `PUT` | 11 |
| `validateMutationEntryTarget` | 11 |
| `getClinicalRecord` | 11 |

No newly introduced Sprint 10 function exceeds CC 10. The listed functions are
pre-existing and were left unchanged to avoid broadening the hardening scope.

## Remaining work and deployment gate

1. Configure and validate production `APP_ORIGIN` and a randomly generated
   `JWT_SECRET` of at least 32 bytes in the deployment secret manager.
2. Configure the Upstash Redis REST URL and token in local and Netlify
   deployment environments.
3. Keep the application undeployed until production configuration and
   operational controls have been independently reviewed.

The `.env.example` contains placeholders only. Neither seeding nor migrations
were run during this review.
