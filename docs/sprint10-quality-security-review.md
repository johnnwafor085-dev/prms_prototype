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
random `JWT_SECRET` of at least 32 bytes, and shared rate limiting. The current
local environment does not meet the first two configuration requirements.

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
- The application has no distributed rate limiter. A shared production
  control is a deployment prerequisite; a process-local limiter was not added.
- `MONGODB_TEST_URI` was configured and its database name differed from
  `MONGODB_URI`. No connection string, username, or password was printed.
  All live integration tests used synthetic fixtures and their own cleanup.
- The local environment does not define `APP_ORIGIN`, and the JWT secret is
  shorter than 32 bytes. Production mutations/token operations will fail
  closed until valid deployment configuration is supplied.

## Verification

| Command | Result |
| --- | --- |
| `npm run test:sprint10` | PASS — 9 tests |
| `npm test` | PASS — 60 tests |
| `npm run lint` | PASS |
| `npx tsc --noEmit` | PASS |
| `npm run build` | PASS on standalone retry |
| `git diff --check` | PASS |
| `npm run test:sprint6:integration` | PASS — synthetic replica-set integration |
| `npm run test:sprint7:integration` | PASS — synthetic appointment/concurrency integration |
| `npm run test:sprint8:integration` | PASS — synthetic staff/pharmacy/lab integration |
| `npm run test:sprint9:integration` | PASS — synthetic billing/reconciliation integration |

One production build attempt was run concurrently with the complete test suite
and failed with a Node.js out-of-memory error during TypeScript checking. The
same build passed when rerun alone; no code change was required to resolve it.
The Sprint 9 integration test was rerun and passed after the final reporting
service refactor.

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
2. Provide shared rate limiting at the hosting edge or through a distributed
   store.
3. Keep the application undeployed until production configuration and
   operational controls have been independently reviewed.

The `.env.example` contains placeholders only. Neither seeding nor migrations
were run during this review.
