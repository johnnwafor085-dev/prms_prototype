# PRMS demo mode

Demo mode reuses the existing Next.js, MongoDB/Mongoose, JWT-cookie
authentication, five-role permission model, and single-hospital data model.
With `DEMO_MODE` unset or anything other than the exact string `true`, the
demo-specific behavior is disabled.

## Runtime configuration

| Variable | Requirement |
| --- | --- |
| `DEMO_MODE` | Set to the exact string `true` to enable the demo. Default is `false`. |
| `MONGODB_URI` | Normal application connection URI, such as the local development database. It remains unchanged when demo mode is enabled. |
| `DEMO_MONGODB_URI` | Required when `DEMO_MODE=true`; used by both application runtime and reset script. Its database path and connected database must both be exactly `prms_demo`. |
| `JWT_SECRET` | Existing strong signing secret; do not reuse development or production secrets. |
| `APP_ORIGIN` | Exact public HTTPS origin of the demo deployment. |

If demo mode is enabled and MongoDB's database name cannot be verified or is
not exactly `prms_demo`, startup fails. Rate limits use the configured MongoDB
database's `prms_rate_limit_state` collection. The reset gate and ownership
lease use `prms_demo_write_coordination`; renewable writer permits are stored
separately in `prms_demo_writer_permits`. Neither coordination collection has
a TTL index; application queries reclaim expired state using MongoDB server
time.
Database/index/operation failures fail closed: protected requests receive HTTP
`503`, while unexpected enforcement errors receive HTTP `500`. No local
in-memory counter is used.

The existing policies are preserved:

| Policy | Limit | Window | Identifier |
| --- | ---: | --- | --- |
| Password login | 5 | 15 minutes | Trusted client IP |
| Demo role login | 20 | 15 minutes | Trusted client IP |
| Authenticated API | 120 | 1 minute | Verified user ID |
| General API | 300 | 1 minute | Trusted client IP |
| Demo mutations | 60 | 1 minute | Actor and trusted client IP |

Each event is stored as a timestamp in a single document for a hashed
policy/identifier key. An atomic MongoDB update pipeline prunes events outside
the rolling window and admits a request only when the count remains below its
policy limit. The database server's `$$NOW` is used for consistent timing
across serverless instances. An expiry index automatically removes inactive
records after their window; TTL cleanup delay does not affect rate decisions,
which always filter the event timestamps.

The collection is separate from all clinical/application collections. It is
created on first enforcement and gets an `expiresAt` TTL index if needed; no
existing collection, patient record, or index is dropped or modified. In demo
mode, the existing database safeguards ensure this collection is created only
in `prms_demo`. MongoDB must support aggregation-pipeline updates (MongoDB
4.2+).

## Seed accounts and data

The reset creates five stable accounts with the existing roles: Administrator,
Doctor, Receptionist, Pharmacist, and Laboratory Technician. The browser sends
only the selected role to `POST /api/auth/demo-login`; the server validates it
against the fixed role allowlist, loads the matching stable account, and issues
the existing JWT cookie. No password, password hash, or secret is sent to the
client. Ordinary password login rejects these seeded account IDs while demo
mode is on.

The synthetic Greenfield Specialist Hospital dataset contains 30 patients,
12 completed encounters with fictional prescriptions, 10 appointments, three
medicines and inventory movements, three laboratory tests with six completed
requests/results, service charges, six invoices/payments, staff, departments,
and hospital settings. Contact addresses use reserved `.test` domains, phone
numbers are visibly fictional, and dates are generated relative to the day of
the reset. The banner states: **“Demo environment. Do not enter real patient
information.”**

## Restricted operations

Demo-mode service and route behavior blocks staff and account changes,
service-charge changes, and patient deletion. The API proxy applies the demo mutation rate limit and an early reset-lock
check to every state-changing HTTP method; that proxy check is not the writer
admission control. Each database-mutating API handler also obtains a shared
MongoDB writer permit before it runs and holds it until its complete handler
finishes. This includes patient, appointment, clinical encounter and record,
administration, billing, laboratory, and pharmacy mutation handlers. Login and
logout endpoints do not mutate demo database records. The service layer
continues enforcing the existing demo restrictions, so staff/account,
service-charge, and patient-delete operations remain blocked. Reads remain
available.
There are no server actions in the current application; if added, they must
use the same service-level restrictions and rate-limit/reset-lock controls.

The reset clears documents only in the explicit 16-collection allowlist, then
recreates the fixture documents in one MongoDB transaction. It never drops a
database, collection, or index, and it does not touch any collection outside
the allowlist. It initializes declared model indexes before the reset and
compares index definitions before and after the transaction. An unsupported
transaction, duplicate key, validation error, or index mismatch causes a
visible failure. The transaction aborts all collection clears/inserts if the
fixture write fails.

The reset atomically claims the shared gate and closes admission before it
waits for already-admitted writers to finish. Admission, permit renewal,
permit release, reset ownership, and expired-permit reclamation use atomic
MongoDB operations. Admission transactionally updates the shared gate document
and creates a permit in `prms_demo_writer_permits`; renewals update the permit
document independently. A mutation then starts a MongoDB transaction that
validates its live permit and writes the shared gate document before invoking
the handler. Every model query, document save, and `insertMany` in that handler
uses the fenced transaction session. Existing service transactions reuse this
session rather than opening an independent transaction. The gate write makes
reset closure conflict with any in-flight mutation transaction, while writes
after closure are rejected.

Permits expire after one minute if a process crashes and are renewed every 15
seconds while the handler is running. The reset prunes expired permits and
waits for all valid permits to drain before reading or replacing fixture data;
new permits and mutation transactions are denied while reset ownership is
active. MongoDB transactions require a replica set or sharded cluster. A
transaction or coordination failure fails closed rather than falling back to
unfenced writes. The reset has a two-minute drain timeout. A timeout before
fixture mutation releases the gate safely; once the fixture transaction
starts, an uncertain failure leaves the gate closed until its owner lease
expires, allowing transaction rollback and controlled recovery.

Reset ownership is renewed every five minutes and rechecked inside the fixture
transaction before mutation and before commit. Holding the gate write through
the fixture transaction prevents a writer from entering even if reset
ownership renewal is lost mid-operation. The transaction cannot commit after
the owner lease expires or changes. Releasing a gate is owner-checked and never
removes another writer's permit or reset ownership. MongoDB coordination
failures fail closed:
handlers do not run without an admitted permit, and reset does not proceed
without confirmed ownership and a drained writer list. Expired writer permits
and reset ownership are reclaimed using MongoDB server time, so crashed
processes cannot block operations permanently. The protocol coordinates
application handlers only; external writers that bypass the application do
not participate and must not be given demo database credentials.
Existing demo JWT cookies remain valid because stable account IDs are
preserved; users are not automatically logged out.

The standalone seed and clinical-revision migration scripts use separate
explicit non-production URI allowlists. When configured to target `prms_demo`,
they also acquire and renew a writer permit; their other development/test
targets retain their existing behavior. The application currently has no
server actions. Any future server action or maintenance writer that can target
the demo database must join this protocol.

## Local setup

1. Provision an isolated MongoDB database named `prms_demo`. Do not point it
   at production.
2. Keep `MONGODB_URI` pointed at the existing development database. Set
   `DEMO_MODE=true` and set `DEMO_MONGODB_URI` to the isolated `prms_demo`
   connection. The application runtime and reset script both use this
   demo-specific URI while demo mode is enabled. Configure the existing
   `JWT_SECRET` and `APP_ORIGIN` in the local environment file.
3. Run the reset only when intentionally replacing all documents in the
   allowlisted demo collections:

   ```powershell
   npm run demo:reset -- --confirm-demo-reset=prms_demo
   ```

4. Start the app and confirm the warning banner, the five role buttons, login,
   representative data in each module, and a blocked deletion/account/charge
   edit. Never enter real patient information.

The reset requires both `DEMO_MODE=true` and the explicit confirmation flag.
The output contains database name, document counts, and index counts only; it
does not print connection strings or credentials.

## Nightly and manual reset

`.github/workflows/reset-demo.yml` runs nightly and via `workflow_dispatch`.
Configure the repository Actions secret:

- `DEMO_MONGODB_URI`: dedicated connection string targeting `prms_demo`

The workflow maps that secret to `DEMO_MONGODB_URI`. The application runtime
and reset script therefore use the same demo database without changing the
normal `MONGODB_URI` development configuration.

The workflow uses a non-cancelling concurrency group so overlapping reset
runs queue rather than interrupt a transaction. The script rechecks the flag,
URI database name, connected database name, explicit confirmation argument,
and lock acquisition. A failed gate exits non-zero and remains visible in
Actions; it is not retried with weaker safeguards. MongoDB transactions make
the collection replacement atomic. If the run process is interrupted before
commit, MongoDB aborts the transaction; if interrupted after commit, the next
confirmed run restores the same stable fixture IDs. Active demo sessions
retain their cookies, but the lock pauses their writes during reset.

## Testing

`npm run test:demo` runs offline database-name, flag-off, direct service-block,
writer fail-closed, renewal-abort, middleware-fencing, and proxy tests. The
MongoDB rate-limit and writer
coordination integration test requires
`MONGODB_DEMO_TEST_APPROVED=true` plus `MONGODB_DEMO_TEST_URI` targeting exactly
`prms_transaction_test`, and must differ from `MONGODB_URI` and the application
database name. It creates data
only in `prms_rate_limit_state`, `prms_demo_write_coordination`, and
`prms_demo_writer_permits` plus unique documents in
`prms_demo_writer_fence_probe`, removes only its unique test records, and never
drops a collection or resets application data. It verifies concurrent writer
permits, Mongoose write-session binding, transactional fence contention with
reset acquisition, reset admission closure, drain completion, expiry/crash
recovery, reset ownership, contention, timeout recovery, and database
unavailability against real MongoDB.

The demo reset integration test uses that same approved
`MONGODB_DEMO_TEST_URI` and is limited to the disposable `prms_transaction_test`
database. It refuses `prms_demo`, requires the URI to differ from
`MONGODB_URI`, and verifies the connected database name before performing any
reset or cleanup. It verifies an active writer is drained before reset
proceeds, checks that admission stays closed during drain, and confirms a drain
timeout reopens admission safely. It also removes a visitor-created test
patient, checks stable fixture counts, and compares index counts. The
integration test empties only the allowlisted test collections afterward; it
never falls back to `MONGODB_URI`.

The integration test database must be disposable and separate from any shared
demo environment. The test account should be restricted to that database. Do
not set `MONGODB_DEMO_TEST_APPROVED=true` unless the target, permissions, and
absence of non-test data have been verified independently. If the URI is
missing or approval is absent, integration tests are skipped; if approval is
set but the URI names a protected or unexpected database, they fail before
connecting.
