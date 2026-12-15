# PRMS demo mode

Demo mode reuses the existing Next.js, MongoDB/Mongoose, JWT-cookie
authentication, five-role permission model, and single-hospital data model.
With `DEMO_MODE` unset or anything other than the exact string `true`, the
demo-specific behavior is disabled.

## Runtime configuration

Set these values only in the isolated demo deployment:

| Variable | Requirement |
| --- | --- |
| `DEMO_MODE` | Set to the exact string `true` to enable the demo. Default is `false`. |
| `MONGODB_URI` | Application connection URI whose database path is exactly `prms_demo`. Startup also verifies the connected database name. |
| `JWT_SECRET` | Existing strong signing secret; do not reuse development or production secrets. |
| `APP_ORIGIN` | Exact public HTTPS origin of the demo deployment. |
| `UPSTASH_REDIS_REST_URL` | Dedicated Upstash REST URL. Required for demo login, writes, and reset coordination. |
| `UPSTASH_REDIS_REST_TOKEN` | Matching Upstash token. Never expose it to client code. |

If demo mode is enabled and MongoDB's database name cannot be verified or is
not exactly `prms_demo`, startup fails. Login and state-changing requests fail
closed when Redis rate limiting is unavailable. The application uses the
existing password-login limit of 5 attempts per IP per 15 minutes; the
separate demo-role login allows 20 attempts per IP per 15 minutes. Demo-mode
writes have an additional limit of 60 requests per minute per actor/IP. The expiring Redis
reset lock rejects new state-changing requests while a reset is in progress.

`DEMO_MONGODB_URI` is a separate server/CI-only connection string used by the
reset script. It must also target `prms_demo`; it is never returned to the
browser. Do not configure production application credentials in the demo
deployment. `.env.example` contains placeholders only.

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
service-charge changes, and patient deletion. The API proxy applies the demo
mutation rate limit/reset lock to every state-changing HTTP method; the service
layer repeats the restrictions for the protected operations, so directly
calling an API handler or service does not bypass them. Reads remain available.
There are no server actions in the current application; if added, they must
use the same service-level restrictions and rate-limit/reset-lock controls
before being exposed.

The reset clears documents only in the explicit 16-collection allowlist, then
recreates the fixture documents in one MongoDB transaction. It never drops a
database, collection, or index, and it does not touch any collection outside
the allowlist. It initializes declared model indexes before the reset and
compares index definitions before and after the transaction. An unsupported
transaction, duplicate key, validation error, or index mismatch causes a
visible failure. The transaction aborts all collection clears/inserts if the
fixture write fails.

During reset, new state-changing HTTP requests are rejected while the expiring
reset lock is held; reads may continue. There are deliberately no per-request
mutation leases. A state-changing request already past the proxy when the lock
is acquired may still finish concurrently with the reset, so the reset should
run in a low-traffic window and operators should pause app traffic where
possible. External writers do not honor this application lock; do not give
demo database credentials to other writers. Existing demo JWT cookies remain
valid because stable account IDs are preserved; users are not automatically
logged out.

## Local setup

1. Provision an isolated MongoDB database named `prms_demo` and a dedicated
   Upstash Redis database. Do not point either at production.
2. Set `DEMO_MODE=true`, `MONGODB_URI` to the isolated database, and configure
   the existing `JWT_SECRET`, `APP_ORIGIN`, and Upstash variables in a local
   environment file. Set `DEMO_MONGODB_URI` to the isolated reset connection.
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
Configure repository Actions secrets:

- `DEMO_MONGODB_URI`: dedicated connection string targeting `prms_demo`
- `DEMO_UPSTASH_REDIS_REST_URL`: dedicated reset/demo Redis REST URL
- `DEMO_UPSTASH_REDIS_REST_TOKEN`: matching Redis token

The workflow uses a non-cancelling concurrency group so overlapping reset
runs queue rather than interrupt a transaction. The script rechecks the flag,
URI database name, connected database name, explicit confirmation argument,
and lock acquisition. A failed gate exits non-zero and remains visible in
Actions; it is not retried with weaker safeguards. MongoDB transactions make
the collection replacement atomic. If the run process is interrupted before
commit, MongoDB aborts the transaction; if it is interrupted after commit, the
next confirmed run restores the same stable fixture IDs. A lock expires
automatically if a runner dies. Active demo sessions retain their cookies, but
the lock pauses their writes during reset.

## Testing

`npm run test:demo` runs offline database-name, flag-off, direct service-block,
and fail-closed proxy tests. The reset integration test runs only when
`MONGODB_DEMO_TEST_URI` targets an isolated `prms_demo` database, differs from
`MONGODB_URI`, and the Upstash variables are configured. It verifies reset
twice, removes a visitor-created test patient, checks the stable fixture
counts, and compares index counts. The integration test empties only the
allowlisted test collections afterward; it never falls back to `MONGODB_URI`.

The test database and Redis must be disposable and separate from any shared
demo environment. Set `MONGODB_DEMO_TEST_URI` explicitly before running the
integration test. Do not run that test against a shared or production database.
