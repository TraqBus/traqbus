# Test plan (V1 sellable pilot, 15 Dec 2026)

What must be true, and the test that proves it. "Auto" means it runs in CI today.

## Layers

| Layer | Tool | Runs | Command |
|---|---|---|---|
| Unit (domain) | node:test | Auto | `npm test` |
| Integration (API + Postgres 18) | node:test + disposable schema | Auto | `TRAQBUS_TEST_DATABASE_URL=... npm run test:integration` |
| Client unit/component | vitest + jsdom | Auto per app | `cd apps/<app> && npm test` |
| Contract | OpenAPI 3.1 (`apps/api/openapi.yaml`) | Manual, CI lint pending | issue |
| Hosted smoke (real Clerk) | `scripts/smoke-staging-trip.mjs` | After staging flip | `npm run smoke:staging` |
| E2E (three panels, browser) | Playwright + fresh database | Local; CI job added, not yet run | `cd e2e && npm run test:e2e` |
| Load | k6 (`tests/load/pilot.js`), seeded by `tests/load/seed-load.mjs` | Laptop smoke only; staging pending | see `tests/load/README.md` |

## Behaviours to prove

**Trip lifecycle (phone).** Publish (201, then 200 on replay, 409 on conflicting replay). Start
is idempotent and returns the same captureSession. Fixes are idempotent per sequence, and a
same sequence with a different body gets 409. End requires finalSequence to equal both the
count and the max. A completed trip rejects new fixes. Covered by integration `trip-http` and
the hosted smoke.

**Crew client capture.** Sequences are strict 1..N. A position offered mid-send is dropped. A
failed send is latched and resent byte-identical. flush() drains before end. Covered by
`apps/crew/src/capture.test.ts`.

**Hardware ingestion.** Unknown, revoked and wrong-secret devices all get an identical 401.
Batch validation: empty, more than 100, bad latitude, and non-integer time all get 400.
Batches are idempotent. A device trip needs a known same-school vehicle. A device trip reads
the newest position. A phone trip ignores device data. A late old reading is stale. A device
trip ends with finalSequence 0. Covered by integration `device-ingest`.

**Tenant isolation and authorization.** Role-scoped discovery. A cross-school guardian gets
404 on the snapshot and sees nothing in discovery. Revoked members lose access. Fixture auth
is refused under NODE_ENV=production. Covered by integration `trip-discovery`, `auth`, `boot`
and the hosted smoke.

**Freshness honesty.** Fresh at 30 s or less, stale after that. Scheduled and no-fix trips
are unavailable. Completed trips show null latest. Covered by integration `trip-http`,
`device-ingest` and the Parent component tests.

**Client auth.** In a prod build the fixture headers are absent from the bundle (grep `dist`).
The prod headers carry Bearer, school and role. Covered by api tests (#91).

## Load targets (pilot scale)

The pilot is 100 schools, about 2,000 buses, and 1 fix or position every 10 s per bus, which
is about 200 writes/s. Add guardian reads at peak (20k parents polling every 15 s), about
1,300 reads/s. Pass criteria: p95 under 300 ms, no errors, and the pool stays below
saturation. The k6 scripts live in `tests/load/` (#103).

## E2E (Playwright)

One script drives Admin publish, then Crew start with mocked geolocation, then Parent seeing
fresh, then Crew end, then Parent seeing completed. It runs against a locally booted API and
the three Vite dev servers. Lives in `e2e/`; see the README for how to run it.

**Push notifications.** Start and end each write exactly one outbox event in the trip
transaction, and a rolled-back transition writes none. Delivery reaches only active guardians
linked to students on the trip, and only once. Payloads carry no location. Transport failures
back off and retry, with up to 6 attempts. Unregistered tokens are deleted. Alerts older than
15 minutes expire unsent. Covered by integration `notifications`. Still manual: a real Expo
push to a phone (needs the native app, #109).

**Runtime grants.** `trip-http` runs the API under `apps/api/runtime-grants.sql`, so a
migration that adds a table without a grant fails CI.
