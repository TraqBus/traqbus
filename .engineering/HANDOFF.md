# TraqBus handoff · dated trip foundation

Start in the nested `traqbus/` checkout whose Git origin is `TraqBus/traqbus`. The surrounding folder contains earlier design work. Run `git status -sb` and inspect the branch before editing. Use feature branches and draft PRs. Read [current state](CURRENT_STATE.md) for the latest gate and [startup checklist](RESUME.md) for the agent workflow.

## Where we are

The stack and scope are established. We are building the **backend foundation for the first dated trip**, which sits between setup and the first all-panel journey in the [release sequence](releases/sellable-pilot.md#sequence). The days in that release brief are a plan. This checkpoint describes implementation progress.

| Layer | Current evidence |
|---|---|
| Main baseline | In-memory trip domain, two-school synthetic fixture, three unit tests and engineering records. |
| Feature branch `feat/postgres-trip-api` | PostgreSQL migration and adapter, Fetch Request/Response handler, integration cases and CI job. The offline-close and crew-revocation fixes are local until the branch is pushed. |
| Verification | Three domain tests and TypeScript checks ran locally. The migration was accepted by PostgreSQL 18 in single-user mode. The founder reported a green full integration suite against direct Neon. The updated branch still needs its GitHub PostgreSQL 18 CI result. |
| Later | Hosted HTTP process, production sign-in, school onboarding UI, routes/stops, guardian and dispatch views, crew phone queue and real-device tests, app signing, load evidence and release operations. The five business modules follow the core. |

## Walk one trip through the code

1. **Publish.** A dispatcher supplies a stable trip UUID, date, crew and student IDs. The handler validates inputs and the database stores the trip and roster together. A retry of an identical plan returns the existing trip. A conflicting plan for the same trip ID returns a conflict. [HTTP handler](../apps/api/src/trips/http.ts) · [PostgreSQL adapter](../apps/api/src/trips/postgres.ts)
2. **Start.** The assigned active crew member starts the trip and receives a capture session. Repeating start while active returns that session. The session binds the crew's later writes to the active run. [Trip contract](TRIP_SLICE.md)
3. **Observe.** The guardian snapshot joins the authenticated school, trip roster, active school membership and guardian grant. A school-issued roster number is a school-scoped reference. One student can have multiple guardian accounts. Revocation is checked on the next snapshot. The test authenticator lives in the test harness. [Identity model](decisions/0003-tenant-onboarding.md) · [Database constraints](../apps/api/migrations/001_trip_slice.sql)
4. **Replay.** Crew fixes are numbered from 1 for this session. The store serializes capture writes through the trip row and responds after commit. An exact retry has one durable effect, and the greatest committed sequence remains the visible location. A conflicting payload with the same sequence is rejected. [Store](../apps/api/src/trips/postgres.ts)
5. **End.** The client is expected to stop capture locally, drain its queue and submit the final sequence. The database refuses closure if committed fixes are missing. An identical end retry succeeds. Phone-side capture and queued recovery still need implementation and real-device verification. [Contract](TRIP_SLICE.md) · [Review record](reviews/0003-postgres-trip-api.md)

Crew revocation marks membership inactive while preserving historical assignments. Revocation applies to subsequent requests. A request authorized before a concurrent revocation can still finish. The integration case covers subsequent denial and shared user IDs across schools.

## Why direct SQL here

The current store uses the PostgreSQL driver `pg` with parameterized SQL and a checked-in migration. The first slice depends on composite tenant foreign keys, explicit transaction ordering, a row lock shared by start/fix/end and an indexed latest-location query. Those rules are visible in one adapter. One checked-out client executes each transaction, including commit and rollback. [node-postgres transactions](https://node-postgres.com/features/transactions)

The trade-off is that `query<Row>()` describes the result TypeScript expects. The compiler cannot validate SQL column names against the live schema. PostgreSQL-backed tests are essential. An ORM can reduce repetitive CRUD and mapping, and a typed query builder can improve query composition and type feedback. Neither removes the need to design school boundaries, uniqueness and transaction semantics.

The original blueprint proposes **Kysely plus reviewed SQL migrations**. Kysely is a typed SQL query builder. Its adoption remains open. Revisit when the next persistence module gives us repeated queries or schema drift to measure. Keep any tooling decision scoped to the adapter so clients and API contracts stay independent of it. The current slice provides evidence about behavior and maintainability. It provides no benchmark comparing data-access libraries. [Blueprint](../base_docs/School_Bus_Architecture_Blueprint.md) · [Kysely](https://kysely.dev/)

## Run it yourself

From the actual checkout, on the feature branch, install and run the quick checks:

```bash
git status -sb
node --version
npm ci
npm run typecheck
npm test
```

The three unit tests exercise the in-memory domain. For the request handler and SQL store, use a disposable PostgreSQL 18 instance. With Docker running, an example local instance is:

```bash
docker run --rm -d --name traqbus-integration-db \
  -e POSTGRES_PASSWORD=traqbus-test \
  -p 127.0.0.1:55439:5432 postgres:18
docker exec traqbus-integration-db pg_isready -U postgres
TRAQBUS_TEST_DATABASE_URL=postgres://postgres:traqbus-test@127.0.0.1:55439/postgres \
  npm run test:integration
docker stop traqbus-integration-db
```

Wait for `pg_isready` to report that the database accepts connections before running the suite. The suite creates and removes its own schema and role. Its setup login needs those permissions. Handler queries run under the restricted role. Open [the integration test](../tests/integration/trip-http.test.mjs) alongside the output and follow publish, denial, start, out-of-order GPS, early close, revocation and successful close. Use a test database and synthetic records.

The suite calls the Fetch handler directly. It exercises real PostgreSQL queries and transactions when the database is attached. Hosted transport, production identity, real phones and load each have their own verification gate. CI is configured to run the integration suite on PostgreSQL 18. [CI workflow](../.github/workflows/test.yml)

## Catch-up reading order

1. For intent, read the [release brief](releases/sellable-pilot.md) and the accepted [stack ballot](decisions/0001-stack-evaluation.md).
2. For security and business rules, read the [onboarding decision](decisions/0003-tenant-onboarding.md) and [trip contract](TRIP_SLICE.md).
3. For code, read the [migration](../apps/api/migrations/001_trip_slice.sql), [handler](../apps/api/src/trips/http.ts), [adapter](../apps/api/src/trips/postgres.ts), then [run the integration walkthrough](../tests/integration/trip-http.test.mjs).
4. For review status, read the [independent ballots](reviews/0003-postgres-trip-api.md). For learning and public explanations, use the [founder guide](LEARN_AND_BUILD.md) and [publishing workflow](PUBLISHING.md).

## Resume with Claude

Open Claude Code in the actual checkout on `feat/postgres-trip-api`. The repo entry point is [CLAUDE.md](../CLAUDE.md). A short first prompt if automatic discovery fails:

> Resume TraqBus from .engineering/CURRENT_STATE.md and .engineering/HANDOFF.md. Verify the current branch and PR, publish outstanding commits through the existing feature branch, and check the PostgreSQL 18 gate. Continue the next unchecked action within the core release. Use the independent review loop for code fixes and report evidence you actually obtained.

The next gate is **push this branch and obtain green PostgreSQL CI for the implementation**. If integration fails, fix it on the feature branch and run the [independent review loop](reviews/REVIEW_LOOP.md). After that, wire the documented contract into a hosted development process and the first panel flow. Parent signing and Crew device setup can proceed in parallel. Production identity remains an open decision.

## Migrations and hosted development database

The first migration, [001_trip_slice.sql](../apps/api/migrations/001_trip_slice.sql), is applied by the integration harness to a disposable schema. A deploy-time migration runner is still open. Keep applied migrations immutable and add forward migrations for schema changes.

Kysely query adoption and migration execution are separate. We can adopt the query builder in a new persistence module and retain reviewed SQL migrations. If we choose Kysely's Migrator, use one ordered migration history. A provider or thin migration wrapper can execute the canonical SQL. For a database where 001 has already been applied, verify the schema, record the validated baseline, and apply later migrations from that point. Prove fresh install, upgrade from the baseline and repeat execution in staging before rollout. Migrations should work independently of the current application types. [Kysely migrations](https://kysely.dev/docs/migrations)

Neon is selected for initial hosted development. Use the existing Neon demo database and its **direct** connection for migrations and the integration harness, which changes `search_path` and database role per connection. Keep using the local PostgreSQL 18 CI service for deterministic PR verification. Use a separate limited role for runtime access. Evaluate Neon pooling for normal runtime transactions once the host exists. Store URLs in environment or secret settings. See [Neon connection pooling](https://neon.com/docs/connect/connection-pooling).

For the Neon demo database, copy `.env.example` to `.env.test.local` and set `TRAQBUS_TEST_DATABASE_URL` in that ignored file to the direct URL from the Neon dashboard. Then run `npm run test:integration`. The same command uses the environment value supplied by CI when present. The test login must have permission to create disposable schemas and roles and switch to the test role. The suite creates and cleans up its own schema and role inside the selected database.

For Neon, switch pooling off in the Connect dialog and keep the same demo database selected. Set `sslmode=verify-full` in the local URL if replacing the driver's deprecated implicit TLS behavior. A pooled Neon URL is rejected before the suite modifies any schema. If a database error occurs during a request, the test assertion reports its code without printing connection settings.

## Development transport branch

`feat/dev-trip-transport` is stacked on `feat/postgres-trip-api` so the existing database PR stays reviewable. Review the transport diff against `feat/postgres-trip-api` until that branch lands, then retarget to `main`. The [Node HTTP bridge](../apps/api/src/http-server.ts) adapts socket requests to the existing Fetch handler. The [trip integration harness](../tests/integration/trip-http.test.mjs) starts an ephemeral loopback listener and exercises the same two-school journey through real HTTP with synthetic identity. No public runtime entry point or production sign-in is configured.

Run `npm run test:transport` for the bridge-only loopback tests. Run `npm run test:integration` for the full transport and trip sequence with the configured test database. The prior founder-reported green Neon run applies to the pre-bridge branch. The transport branch needs fresh socket and database evidence.
