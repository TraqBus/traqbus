# TraqBus handoff · taking over (Codex or Claude)

Start in the nested `traqbus/traqbus/` checkout (Git origin `TraqBus/traqbus`) — that is the git root; the surrounding folder is stale staging. Run `git status -sb` first. Read [CURRENT_STATE](CURRENT_STATE.md) then this file. The durable, authoritative plan lives on GitHub: **[discussion #30](https://github.com/TraqBus/traqbus/discussions/30)** (the 2-week V1 plan + the map of the whole repo), the milestones P1-P4, the issues, and the `reviews/` records. This doc and CURRENT_STATE are the quick-start and are kept uncommitted.

## Where we are (as of this handover)

The dated-trip backend and the V1 plan are established; the deployable, authenticated backbone is built and in review.

| Thing | State |
|---|---|
| Merged to `main` | Trip slice (#10), server-time freshness (#28), Node HTTP bridge (#27), council/plan docs (#26). |
| **PR #79 open — `feat/deployable-backend`** | Composition root + OIDC auth seam + migration runner. Review loop converged (Security + first-principles Approve, QA Conditional-hygiene). **CI green. Ready for the Head of Engineering to merge.** It closes #37/#38/#39. |
| Deferred (parked `deferred-post-v1`) | Scale levers: batch ingest #11, read model #12 (measure-first showed no month-3 need), pooler #13, k6 #14, partitioning #22. |
| Not built | Hosted deploy (Dockerfile/fly.toml #40), production Clerk keys, the three clients (#45-48), onboarding/routes/invitations API (#51-55), real-device, release ops. |

**HoE decisions made** (issues #31-#36 closed): identity = managed OIDC **Clerk**; hosting = **Fly.io**; distribution = Apple+iPhone+Play in hand (Parent iOS+Android; Crew iOS a stretch); secrets = GitHub Environments; tenant isolation = composite-FK for V1. ADRs [0005](decisions/0005-identity-provider.md) / [0006](decisions/0006-hosting.md).

## The code (apps/api/src)

- `trips/trip.ts` — in-memory trip domain (state machine, invariants, dedupe); the reference model for unit tests.
- `trips/http.ts` — `tripHttp`: routing, validation, role checks, error→status. Takes an injected `authenticate`.
- `trips/postgres.ts` — `postgresTrips`: the store. Short transactions, `FOR UPDATE OF t`, idempotent inserts, DB-resolved tenant isolation, server-time freshness.
- `http-server.ts` — Node socket ⇄ `fetch` Request/Response bridge. Body cap, abort on disconnect, strips hop-by-hop, no error leak.
- `auth.ts` — **the identity seam.** `oidcAuthenticate` (jose: RS256-pinned, issuer, expiry, audience-or-`azp`) and a dev-only `fixtureAuthenticate`. **Role is resolved from `school_members` in the DB, never from the token;** the client sends the acting role via `traqbus-role` so a multi-role account resolves correctly.
- `main.ts` — composition root: pool from env, wires auth + handler, `/healthz` + `/readyz`, graceful SIGTERM/SIGINT drain, refuses fixture-auth and superuser DB role in production, fail-closed `AUTH_MODE`.
- `scripts/migrate.mjs` — deploy migration runner: ordered, per-file transaction, `schema_migrations` ledger, advisory lock, `--baseline --through`.
- Migrations: `001_trip_slice.sql`, `002_fix_received_at.sql` (003 trip_latest was deferred with #12, not on `main`).

## Run it yourself

```bash
git status -sb
node --version        # Node >= 24
npm ci
npm run typecheck
npm test              # 3 domain unit tests, no DB

# Integration (13 tests: trip-http, transport, auth, migrate, boot) need PostgreSQL 18.
docker run --rm -d --name traqbus-db -e POSTGRES_PASSWORD=ci -p 127.0.0.1:55441:5432 postgres:18
until docker exec traqbus-db pg_isready -U postgres; do sleep 0.5; done
TRAQBUS_TEST_DATABASE_URL=postgres://postgres:ci@127.0.0.1:55441/postgres npm run test:integration
docker rm -f traqbus-db
```
The suites create and drop their own disposable schemas/roles. CI runs the same against a `postgres:18` service ([test.yml](../.github/workflows/test.yml)). A real local server can be booted with `AUTH_MODE=fixture DATABASE_URL=... npm start`, but no production identity/host is wired yet (fixture mode trusts headers; it refuses to start under `NODE_ENV=production`).

## How we work (follow this exactly)

- **Branch + PR per change.** Direct pushes to `main` need explicit authorization. The HoE (founder) merges.
- **Per-PR council review loop** ([REVIEW_LOOP.md](reviews/REVIEW_LOOP.md)): spawn fresh, independent, read-only specialists (include first-principles + QA), each scoped to one boundary, collect all votes before feedback, fix, then a verification round until clean. Record one concise review in `reviews/`.
- **Standing rule (new):** every agent — reviewer, implementer, planner — must web-search current authoritative sources each call, cite them at a version/date, and note what it learned. This round it caught Clerk's missing-`aud`, Fly's 5s/SIGINT grace, and jose's implicit alg allowlist — none of which are in training memory.
- **Doc cadence** ([ADR 0004](decisions/0004-doc-cadence.md)): no per-step record commits; ADRs for decisions, one review record per PR, issues/discussions for backlog.
- **High-impact decisions** (identity, hosting, tenant/privacy, destructive, production) are the HoE's call — bring an ADR with options + a recommendation; don't decide unilaterally.

## Next actions (P1, in order)

1. Merge PR #79 (HoE).
2. `#40` CI/CD deploy-staging + `fly.toml`/Dockerfile (set `kill_signal=SIGTERM`, `kill_timeout=15`, health check → `/readyz`, migrate as a `release_command`; see ADR 0006).
3. `#41` freeze the `/v1` OpenAPI contract + shared validators; `#42` canonical two-school fixtures + `seed:staging`; `#43` rebase `feat/dev-trip-transport` onto main (or confirm the bridge already landed via #27).
4. `#51-#55` onboarding/routes/invitations API; `#45-#48` client scaffolds (need founder accounts).

**Founder setup that unblocks real wiring (10 min):** create a **Clerk** app → put `OIDC_ISSUER`/`OIDC_JWKS_URI` + one of `OIDC_AUDIENCE`/`OIDC_AUTHORIZED_PARTIES` in the staging env (Clerk's default token has no `aud`, so one is required); create a **Fly** account. Until then the fixture shim keeps everything moving.

## Resume prompt (if auto-discovery fails)

> Resume TraqBus from .engineering/CURRENT_STATE.md and .engineering/HANDOFF.md and GitHub discussion #30. Verify the branch and open PRs. Continue P1 in the order above, one PR at a time, each through the independent review loop in REVIEW_LOOP.md (fresh reviewers, web-search current sources, verification round until clean). Report only evidence you actually obtained. Bring high-impact decisions to the Head of Engineering as ADRs.

Catch-up reading: [sellable-pilot brief](releases/sellable-pilot.md) · [stack ADR 0001](decisions/0001-stack-evaluation.md) · [onboarding ADR 0003](decisions/0003-tenant-onboarding.md) · [trip contract](TRIP_SLICE.md) · [C4 model](diagrams/C4_ARCHITECTURE.md) · review records `reviews/0003`-`0006`. A private learning/publishing log lives outside the repo at `../LEARNING_LOG.md`.
