This is a [Next.js](https://nextjs.org) project bootstrapped with [`create-next-app`](https://nextjs.org/docs/app/api-reference/cli/create-next-app).

## Getting Started

First, run the development server:

```bash
npm run dev
# or
yarn dev
# or
pnpm dev
# or
bun dev
```

Open [http://localhost:3000](http://localhost:3000) with your browser to see the result.

## Isolated public demo mode

The optional demo environment uses an isolated MongoDB database named
`prms_demo`, synthetic Greenfield data, guarded role-based demo login, and
fail-closed MongoDB-backed rate limiting. Keep `DEMO_MODE` disabled outside that
environment. Setup, reset safeguards, required environment variables, and
testing instructions are in [docs/demo-mode.md](./docs/demo-mode.md).

You can start editing the page by modifying `app/page.tsx`. The page auto-updates as you edit the file.

This project uses [`next/font`](https://nextjs.org/docs/app/building-your-application/optimizing/fonts) to automatically optimize and load [Geist](https://vercel.com/font), a new font family for Vercel.

## Learn More

To learn more about Next.js, take a look at the following resources:

- [Next.js Documentation](https://nextjs.org/docs) - learn about Next.js features and API.
- [Learn Next.js](https://nextjs.org/learn) - an interactive Next.js tutorial.

You can check out [the Next.js GitHub repository](https://github.com/vercel/next.js) - your feedback and contributions are welcome!

## Deploy on Vercel

The easiest way to deploy your Next.js app is to use the [Vercel Platform](https://vercel.com/new?utm_medium=default-template&filter=next.js&utm_source=create-next-app&utm_campaign=create-next-app-readme) from the creators of Next.js.

Check out our [Next.js deployment documentation](https://nextjs.org/docs/app/building-your-application/deploying) for more details.

## Sprint 5 Patient Management

Patient records now support optional email and emergency-contact fields, plus a
controlled `Active`/`Inactive` status. Existing records remain compatible; status
and optional fields default or remain absent rather than being fabricated.

Patient search supports the patient ID, name, phone, email, and status filters,
with server-side pagination and sorting. API reads are available to Admin,
Doctor, and Receptionist roles. Admin and Receptionist roles may create and
update patients/statuses; permanent deletion remains Admin-only.

Useful validation commands:

- `npm test` - runs focused Sprint 5 contracts and service guards
- `npm run lint` - runs the configured Next.js/TypeScript lint checks
- `npx tsc --noEmit` - checks TypeScript
- `npm run build` - creates the production build

### Sprint 5.1 Security Notes

Patient routes use operation-specific server-side role policies. Receptionists
may update only the allowlisted demographic/contact fields. Only administrators
may change status or permanently delete records. Doctors have read access but
cannot modify patient profiles. The update service repeats field authorization
so direct service calls cannot bypass the route policy.

Patient detail responses are explicit allowlist DTOs and do not include MongoDB
`_id` or unspecified clinical fields. The Patient model has no clinical notes,
diagnoses, treatments, or medical-history fields. Doctor clinical access is
provided only through the separate encounter endpoints documented below.

JWT verification accepts HS256 only and validates the expected user ID, email,
and role claims. Authentication remains stateless: logging out clears the
browser cookie but does not revoke a copied token before its eight-hour expiry.
Cookies are HttpOnly, Secure in production, and SameSite=Lax. Sprint 10 adds
Origin/Referer validation for state-changing API requests; production
deployments must configure the exact `APP_ORIGIN`. This check is not a token
revocation mechanism or a substitute for deployment-level controls.

### Sprint 6.1 Clinical Encounters

Clinical encounters are stored separately from patient demographics and
reference an existing Patient and the authenticated Doctor. Encounter data
uses synthetic records only; this prototype is not a production-ready clinical
system.

Doctors may create encounters, read only their own encounters, and manage their
own open encounters. Administrators have read-only access. Receptionists have
no clinical encounter access. The service layer rechecks the signed-in user's
current database role and encounter ownership.

New encounters start in `Draft` and may transition to `In Progress` and then
`Completed`; an open encounter may instead become `Cancelled`. Completed and
Cancelled encounters are terminal. Patient and attending-Doctor references
cannot be changed. API responses use explicit DTOs and do not expose MongoDB
internal identifiers.

Endpoints:

- `GET /api/clinical-encounters` - list encounters visible to the signed-in
  Doctor or Administrator; optionally filter by `patientId`.
- `POST /api/clinical-encounters` - create a Draft encounter as a Doctor.
- `GET /api/clinical-encounters/[encounterId]` - read an encounter visible to
  the signed-in Doctor or Administrator.
- `PUT /api/clinical-encounters/[encounterId]` - update the date or apply an
  allowed lifecycle transition as the authoring Doctor.

Request contracts reject unknown and protected fields. Automated Sprint 6.1
tests use synthetic fixtures and an in-memory service store; they do not
constitute a live MongoDB integration test. At the Sprint 6.1 baseline,
diagnoses, notes, treatment plans, prescriptions, and clinical-encounter
deletion were outside scope. Sprint 6.2 adds structured diagnoses, notes,
treatment plans, and append-only amendments as described below. Permanent
patient deletion returns HTTP 409 when encounters reference that patient;
existing deletion remains available when no encounter exists.

Patient and Clinical Encounter writes share an atomic
`clinicalEncounterWriteVersion` fence on the Patient document. Encounter
creation and Patient deletion use MongoDB transactions with that shared write
so concurrent operations cannot leave an orphan encounter.

Run ordinary unit tests with `npm test`. Run Sprint 6.1 unit tests with
`npm run test:sprint6`. Atlas replica-set integration tests require an explicit
`MONGODB_TEST_URI` and run separately with
`npm run test:sprint6:integration`; they never fall back to `MONGODB_URI`.

### Sprint 6.2 Structured Clinical Records

Diagnoses, consultation notes, treatment-plan entries, and append-only
amendments are embedded in Clinical Encounter. Patient remains
demographic-focused. Multiple diagnoses, notes, and plans are supported, and
the encounter permits at most one primary diagnosis. Diagnosis `code` and
`codeSystem` are optional user-entered text and must be provided together;
codes are not checked against an external terminology.

Clinical-record access is restricted to the authoring Doctor and
Administrators (read-only). Receptionists have no clinical-record access.
Doctors may modify their own Draft or In Progress encounters. Completed and
Cancelled encounters reject ordinary clinical writes. A Completed encounter
may receive an append-only amendment only from its original authoring Doctor;
amendment content is strictly tied to its target type, and the original entry
is preserved.

Every encounter mutation requires the current `expectedRevision` and performs
an atomic compare-and-swap on encounter ownership, lifecycle, and revision.
Stale or conflicting updates return HTTP 409. Completion is permitted only
from In Progress and requires at least one valid consultation note; diagnoses
and treatment plans are optional.

The clinical-record endpoints are:

- `GET /api/clinical-encounters/[encounterId]/clinical-record`
- `POST /api/clinical-encounters/[encounterId]/diagnoses`
- `PATCH /api/clinical-encounters/[encounterId]/diagnoses/[diagnosisId]`
- `POST /api/clinical-encounters/[encounterId]/consultation-notes`
- `PATCH /api/clinical-encounters/[encounterId]/consultation-notes/[noteId]`
- `POST /api/clinical-encounters/[encounterId]/treatment-plans`
- `PATCH /api/clinical-encounters/[encounterId]/treatment-plans/[planId]`
- `POST /api/clinical-encounters/[encounterId]/amendments`
- `POST /api/clinical-encounters/[encounterId]/prescriptions`
- `PATCH /api/clinical-encounters/[encounterId]/prescriptions/[prescriptionId]`
- `GET /api/patients/[patientId]/clinical-history`

The existing encounter `PUT` operation also requires `expectedRevision` for
date changes and lifecycle transitions. Clinical DTOs omit MongoDB internals,
Patient write-fence values, and user identifiers.

#### Prescriptions and Clinical History

Prescriptions are embedded in their Clinical Encounter and include a required
medication name, dosage, route, and frequency. Strength, duration in days,
quantity, and instructions are optional when they are not applicable. Inputs
are trimmed, bounded, and validated; duration and quantity must be positive
when supplied. Route and frequency use the controlled values in the shared
TypeScript/Zod contract. The Doctor is derived from the authenticated user,
not the request. Prescriptions may be created or updated only by the owning
Doctor while the encounter is Draft or In Progress, with the current
`expectedRevision`. Updates increment the revision exactly once.

Completed prescriptions are not edited in place. The original authoring Doctor
may append a typed, reason-required Prescription amendment to a completed
encounter; the original prescription and prior amendments remain unchanged.
Administrators can read prescriptions and history but cannot modify them.
Receptionists cannot access clinical records.

Clinical history is a read-only projection of Clinical Encounter documents,
not a separate collection. It is returned newest encounter first and includes
encounter status/date, attending Doctor, diagnoses, consultation notes,
treatment plans, prescriptions, and append-only amendments. Doctors see only
encounters they own; Administrators can read all encounters for the patient.
Receptionists are denied access. The patient-detail clinical workflow renders
history as expandable, read-only encounter sections with loading, error, and
empty states. This feature records user-entered prescription information only;
it does not provide dosing recommendations, drug-catalogue validation,
dispensing, or external healthcare integration.

The Sprint 6 suite covers prescription contracts, persistence validation,
revision updates, ownership and role restrictions, append-only amendment
behavior, clinical-history sorting/filtering, and protected route boundaries.
Run `npm test` and `npm run test:sprint6`; live database scenarios require the
explicit test-only `MONGODB_TEST_URI` and are run with
`npm run test:sprint6:integration`.

#### Revision migration

Existing encounters must be backfilled to revision `0` before deploying the
revision-required API. The migration is idempotent and updates only documents
whose `revision` field is absent. It does not update encounter content,
ownership, status, or timestamps. Missing revisions are not treated as revision
zero by the application; reads and writes report that migration is required.

Run the backfill only after reviewing the target and taking the required
operational backup. The migration requires all of the following:

- `MONGODB_MIGRATION_URI`: the dedicated MongoDB URI; there is no fallback to
  `MONGODB_URI`.
- `MONGODB_MIGRATION_APPROVED_HOSTS`: a comma-separated exact-host allowlist
  maintained in trusted, owner-controlled configuration. The project owner
  must supply the actual approved non-production host or SRV cluster identity;
  do not derive this list from the URI being run.
- `--confirm-host=<host>`: the exact host identity parsed from the URI. It must
  also appear in the approved-host allowlist.
- `--confirm-database=<name>`: the exact database name in the URI.
- `--environment=development|test`: exactly one of these non-production labels.

The script accepts a single-host URI or a single-host MongoDB SRV URI. It
rejects multi-host seed lists because it cannot confirm those targets as one
approved identity. For SRV URIs, approve and confirm the URI's cluster hostname.
An environment label alone is not evidence that a target is non-production:
the URI host must match both the owner-managed allowlist and `--confirm-host`,
and the database must independently match `--confirm-database`. The script
also rejects host or database identities containing production/live markers.

Before separately authorising execution, the operator should privately inspect
the URI, compare its host and database to the owner-approved target inventory,
verify the selected environment, and confirm the operational backup. Keep
credentials and complete URIs out of logs, tickets, and documentation. The
placeholders below are not real infrastructure values; the project owner must
provide the approved host identities:

```powershell
$env:MONGODB_MIGRATION_URI = "<reviewed non-production MongoDB URI>"
$env:MONGODB_MIGRATION_APPROVED_HOSTS = "<approved-development-host>,<approved-test-host>"
npm run migrate:clinical-encounter-revisions -- --confirm-host=APPROVED_HOST --confirm-database=DATABASE_NAME --environment=development
```

Missing, malformed, mismatched, or unapproved target configuration fails before
the database connection and migration write. Production/live host and database
markers are rejected as defense in depth; the owner-managed host allowlist is
the target approval control. Do not run this migration against production.

Run the complete unit suite with `npm test`; run the dedicated clinical tests
with `npm run test:sprint6`. Replica-set integration tests require an explicit
`MONGODB_TEST_URI` targeting a separate test database and are run with
`npm run test:sprint6:integration`. Generate maintainability measurements with
`node scripts/extract-metrics.js`; each run writes a new timestamped file under
`metrics/raw` and does not overwrite historical measurements.

### Sprint 7 Appointment Management

Appointments are stored in the dedicated `appointments` collection and refer
to existing Patient and Doctor records. The API returns only the appointment
ID, patient ID/name, Doctor display name, schedule, status, revision, and
reschedule/cancellation audit entries. It does not expose MongoDB identifiers
or clinical encounter information.

Receptionists may create, reschedule, and cancel appointments. Doctors may
view only their own appointments and transition their own Scheduled
appointments to Completed or No-show. Administrators may read all appointments
but cannot change them. Route handlers and the service layer enforce these
permissions; the service re-reads the signed-in user's current database role.
Receptionist appointment access does not grant access to clinical encounters
or clinical history.

Appointment statuses are `Scheduled`, `Completed`, `No-show`, and `Cancelled`.
Only Scheduled appointments may be rescheduled or changed to a terminal
status. Completed, No-show, and Cancelled are terminal. Cancelled slots are
available for reuse. Every reschedule and cancellation appends an audit entry
with the actor, timestamp, previous and new schedule, and cancellation reason.

Date and time inputs are combined explicitly as UTC; the UI labels all schedule
times with the UTC timezone. Duration is an integer from 5 through 480 minutes
in increments of 5. End time is always derived from start time plus duration.
Intervals use half-open semantics `[start, end)`, so adjacent appointments are
allowed while any real overlap is rejected.

Overlap prevention is serialized per Doctor inside MongoDB transactions.
Each create, reschedule, and cancellation transaction increments the Doctor's
hidden `appointmentScheduleVersion` write fence before checking conflicts or
changing the appointment. Competing transactions touching the same Doctor
conflict on this shared document; the transaction driver retries and the
availability query then sees the committed appointment. This strategy
requires a MongoDB replica set or sharded deployment that supports
transactions; the integration test verifies replica-set topology and a
transaction probe before exercising the production services. A Doctor status
update uses an atomic Scheduled-status and revision compare-and-swap.

Appointment creation also increments a separate hidden Patient
`appointmentReferenceWriteVersion` fence inside its transaction. Permanent
Patient deletion checks for any referencing appointment while holding the
same fence, and returns HTTP 409 while one exists. This prevents a concurrent
creation/deletion race from leaving an appointment with a missing Patient.
Rescheduling changes the UTC date, start time, and duration; the assigned
Doctor remains unchanged.

Endpoints:

- `GET /api/appointments` - list appointments visible to the current role;
  supports exact UTC `date` and controlled `status` filters.
- `POST /api/appointments` - Receptionist-only appointment creation.
- `GET /api/appointments/doctors` - Receptionist-only Doctor options for
  scheduling.
- `PATCH /api/appointments/[appointmentId]/reschedule` - Receptionist-only
  rescheduling with the current revision.
- `PATCH /api/appointments/[appointmentId]/cancel` - Receptionist-only
  cancellation with a required reason and current revision.
- `PATCH /api/appointments/[appointmentId]/status` - owning-Doctor status
  update to Completed or No-show with the current revision.

Sprint 7 tests use synthetic fixtures. `npm test` includes the focused
appointment contract, policy, DTO, and authentication tests. Live MongoDB
scenarios run with `npm run test:sprint7:integration`; they require an explicit
`MONGODB_TEST_URI`, a separate database from `MONGODB_URI`, and transaction
support. The integration test never falls back to `MONGODB_URI`; it uses that
value only to verify database separation before connecting to the explicit
test URI. Run `npm run test:sprint7` for the focused suite.

The Sprint 7 maintainability run uses the established
`node scripts/extract-metrics.js` workflow and scans the same application
source directories as previous reports (`app`, `components`, `lib`, `models`,
`services`, `utils`, `types`, and `middleware.ts`). Tests and scripts are not
part of that source scope. Each run records per-function Cyclomatic and
Halstead metrics, aggregate maxima/counts/averages, and writes a uniquely
timestamped JSON report under `metrics/raw`.

### Sprint 8 Staff, Pharmacy, and Laboratory

Sprint 8 adds staff profiles, optional linked login accounts, departments, and
basic hospital contact settings. Staff profiles and login accounts remain
separate records; deactivating a linked staff profile also disables its login.
Reactivating a profile does not automatically re-enable the account. Current
database role and active-account state are checked by protected server routes
and services; roles in a signed token are not treated as authoritative.

The Sprint 8 service permissions are:

| Area | ADMIN | DOCTOR | RECEPTIONIST | PHARMACIST | LABORATORY_TECHNICIAN |
| --- | --- | --- | --- | --- | --- |
| Staff, departments, hospital settings | Manage | No access | No access | No access | No access |
| Pharmacy catalogue and dispensing queue | Read | No access | No access | Read/manage | No access |
| Laboratory catalogue and requests | Read | Read own; create own-encounter requests | No access | No access | Read/manage |
| Clinical encounter/history access | Existing Sprint 6 policy | Existing Sprint 6 policy | No clinical-history access | No access | No access |

Medicine stock changes are recorded as inventory movements. A prescription
can be dispensed only from a Completed encounter when it specifies both a
positive quantity and dispensing unit; older prescriptions without those
optional values remain readable but cannot be dispensed. Dispensing is full
quantity and once-only. The medicine, stock decrement, dispense record, and
inventory movement are written in one MongoDB transaction. The catalogue
medicine must match the prescription's medicine name, strength, and unit.

Doctors may create laboratory requests only for their own open encounter and
the request operation increments the encounter revision in the same
transaction. Technicians collect samples, start processing, record structured
observations, and complete or cancel requests according to the request
lifecycle. Completed results are preserved; only the original result author
may append a correction. Corrections do not replace the original result.
Administrator laboratory access is read-only.

Appointment schedules continue to use UTC; the configured hospital timezone
is contact/profile metadata and does not change appointment interpretation.

Sprint 8 endpoints are grouped under `/api/admin`, `/api/pharmacy`, and
`/api/laboratory`. The dashboard exposes role-gated Administration, Pharmacy,
and Laboratory pages. New account roles do not receive patient clinical
history access.

Run Sprint 8 contract/policy tests with `npm run test:sprint8`; `npm test`
includes those tests with the existing Sprint 5–7 suites. The live production
MongoDB service integration test runs separately with
`npm run test:sprint8:integration` and requires an explicit
`MONGODB_TEST_URI` plus a separately configured `MONGODB_URI` for database
separation checks. It does not fall back to the development URI and requires a
transaction-capable MongoDB replica set or sharded deployment. Fixtures are
synthetic and the test cleans up only its own records. Generate the
Sprint 8 maintainability report using `node scripts/extract-metrics.js`; it
uses the established application-source scope and writes a new timestamped
JSON file under `metrics/raw`.

### Sprint 9 Billing, Payments, Reporting and Analytics

Sprint 9 consolidates the former Sprint 10 billing/payment scope and Sprint 11
reporting scope. No separate Sprint 10 or Sprint 11 planning documents were
present in this repository, so the following are the documented Sprint 9
role and implementation decisions:

- The supported roles remain `ADMIN`, `DOCTOR`, `RECEPTIONIST`, `PHARMACIST`,
  and `LABORATORY_TECHNICIAN`. `RECEPTIONIST` handles routine invoice creation,
  issuance, void requests subject to invoice lifecycle rules, payment recording,
  and payment allocation. Receptionists may view service charges, invoices,
  payment history, and balances, but cannot change service-charge configuration
  or access management reports.
- `ADMIN` has read-only access to invoices, payments, balances, and reports,
  and is the only role that can manage service-charge configuration.
  Administrators cannot create, issue, void, or record financial transactions
  through the routine billing workflow. The `DOCTOR`, `PHARMACIST`, and
  `LABORATORY_TECHNICIAN` roles have no billing or reporting access.
- Existing accounts are not automatically reassigned. Any persisted account
  with an unrecognized role requires an explicitly authorized data review;
  it must not be silently promoted to another role.
- Amounts are stored as integer minor units with an explicit ISO-style
  currency value. This project does not invent service-charge prices.
- Payment recording is manual. No external payment gateway is used.
- UTC is the date/time boundary for reports. Date ranges use inclusive UTC
  ISO 8601 boundaries.

Billing collections preserve server-calculated invoice totals and append-only
invoice history. Invoice lifecycle is `Draft -> Issued -> Partially Paid ->
Paid`; only Draft or unpaid Issued invoices may be voided. Partially paid,
Paid, and already voided invoices cannot be voided, preserving payment history
and preventing inconsistent balances. Payment allocations are transactionally
applied to invoice balances. Required idempotency keys prevent duplicate
payment use.

Endpoints:

- `GET/POST /api/billing/service-charges`
- `PATCH /api/billing/service-charges/[chargeId]`
- `GET/POST /api/billing/invoices`
- `GET /api/billing/invoices/[invoiceId]`
- `POST /api/billing/invoices/[invoiceId]/issue`
- `POST /api/billing/invoices/[invoiceId]/void`
- `GET/POST /api/billing/payments`
- `GET /api/reports?from=<UTC ISO>&to=<UTC ISO>&category=<category>`

The management report derives patient, appointment, pharmacy, laboratory,
invoice, payment, and outstanding figures from persisted application records.
Financial reconciliation compares recorded payment totals with allocated
payment totals. Aggregate reports do not expose clinical content or
patient-identifying details.

Run `npm run test:sprint9` for Sprint 9 contracts and policy tests. The live
billing integration test runs only with an explicit `MONGODB_TEST_URI` and
`npm run test:sprint9:integration`; it verifies database separation and
transaction support and cleans only synthetic records it creates.

#### Independent Sprint 9 review

The independent review corrected two financial-boundary defects:

- Invoice voiding is now prohibited once an invoice is partially paid or paid;
  Draft and entirely unpaid Issued invoices remain voidable. This preserves
  all existing payment history and avoids clearing a balance with payment
  allocations.
- Invoice totals and payment allocation totals are checked for JavaScript
  safe-integer boundaries. Duplicate payment idempotency-key conflicts are
  translated into controlled conflict responses.

Payment allocation and invoice creation transaction callbacks use named
helpers for patient/link validation and invoice-charge resolution. The
allocator updates the invoice balance and append-only history using revision
and outstanding-balance compare-and-swap conditions inside the same MongoDB
transaction that creates the payment.

The live Sprint 6, 7, 8, and 9 integration suites executed successfully after
MongoDB Atlas connectivity was restored. The Sprint 9 integration test verifies
partial and full payment, duplicate idempotency behavior, blocked partial/paid
invoice voiding, and financial reconciliation with synthetic records.

The final independent-review metrics artifact is
`metrics/raw/metrics-extraction-2026-12-08T23-49-05-047Z.json`. It reports 820
functions, 2269 method-level Cyclomatic Complexity, average 2.77, maximum 19,
and 9 functions above CC 10. Newly introduced billing and reporting functions
from the Sprint 9 changes are no longer in the CC > 10 list in that snapshot.
`getManagementReport` remained at CC 12 in that snapshot and was refactored
during Sprint 10; see the Sprint 10 metrics artifact for the current result.

### Sprint 10 Quality, Security, and Deployment Readiness

Sprint 10 hardening adds authentication request validation, same-origin checks
for state-changing API requests, centralized shared rate limiting, route
protection registration, safer runtime configuration validation, seed-target
safeguards, and a focused reporting-service refactor. The Next.js 16
`middleware.ts` entrypoint is migrated to `proxy.ts`; route handlers and
services retain their own authorization checks.

Login input now uses a strict contract and rejects unknown fields. In
production, JWT operations reject secrets shorter than 32 bytes. MongoDB
connection configuration accepts only `mongodb://` and `mongodb+srv://`
targets. The seed script does not use `MONGODB_URI`: it requires an explicitly
configured seed URI, owner-approved exact host allowlist, and matching
`--confirm-host`, `--confirm-database`, and `--environment=development|test`
arguments. The example environment file contains placeholders only.

Copy `.env.example` to `.env.local` for local development. API rate limits use
the configured MongoDB database's `prms_rate_limit_state` collection. Demo
reset ownership uses `prms_demo_write_coordination`; renewable writer leases
use `prms_demo_writer_permits` in that same database. Demo mutations run in
gate-fenced MongoDB transactions, so the demo database must support
transactions; the shared gate serializes demo mutation transactions. Configure
a random JWT secret of at least 32 bytes and
`APP_ORIGIN` to the canonical application origin before production use. No
separate rate-limiting service credentials are required.

Run Sprint 10 unit checks with `npm run test:sprint10`; `npm test` includes
them with the Sprint 5–9 suites. Live database suites must use the explicit,
isolated `MONGODB_TEST_URI` and are not run against `MONGODB_URI`. The Sprint
10 verification report is in
[`docs/sprint10-quality-security-review.md`](./docs/sprint10-quality-security-review.md).

Verified 2026-12-09: after adding distributed rate limiting, `npm test` passed
70/70 tests and the Sprint 10 focused suite passed 19/19; lint, TypeScript, and
`git diff --check` passed. The production build passed with a 4 GB Node heap
after a default-heap run exhausted memory during TypeScript checking. The
Sprint 6–9 live integration suites passed against the isolated test database
in the preceding Sprint 10 verification; they were not rerun for this
rate-limit-only change.

The final maintainability artifact is
`metrics/raw/metrics-extraction-2026-12-09T10-25-10-036Z.json`. Compared with
the Sprint 8 baseline it has 835 functions, total CC 2324, mean CC 2.78,
maximum CC 19, and 8 functions above CC 10. The Sprint 10 report contains the
full Halstead comparison and remaining high-complexity list. No production deployment was performed. The current local environment lacks
`APP_ORIGIN` and its JWT secret is under the production minimum; provide those
values before any production deployment. Current rate-limit behavior and
MongoDB storage requirements are documented in
[`docs/demo-mode.md`](./docs/demo-mode.md).
