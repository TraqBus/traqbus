# ADR 0006 · Hosting and runtime

**Status** Approved by the Head of Engineering.

## Decision

Run the API as a **long-lived Node process on Fly.io**, with **Neon** as the database (unchanged). The process is the composition root (`apps/api/src/main.ts`): it builds the pool from env, wires the OIDC `authenticate`, mounts the trip handler behind the Node HTTP bridge, and serves `/healthz` (liveness) and `/readyz` (DB reachable). Graceful `SIGTERM`/`SIGINT` drains in-flight work and closes the pool.

A persistent process (not serverless functions) is required because the HTTP bridge and `pg` pool are long-lived; serverless would churn connections and break the socket model.

Config is env-only, supplied via GitHub Environments and Fly secrets (ADR 0007). The runtime connects under a **non-owner** DB role; `main` logs the role and refuses to start as a superuser in production.

Env contract: `DATABASE_URL`; `PORT`; `AUTH_MODE` (`oidc` | `fixture` — unset refuses to start); `NODE_ENV` (load-bearing — gates the fixture-auth and superuser refusals; set `production` on Fly); `OIDC_ISSUER`/`OIDC_JWKS_URI` and one of `OIDC_AUDIENCE` / `OIDC_AUTHORIZED_PARTIES`; `PG_POOL_MAX`, `PG_CONNECT_TIMEOUT_MS`, `PG_IDLE_TIMEOUT_MS`.

Fly specifics (the `fly.toml` lands with #40): default `kill_signal` is `SIGINT` and `kill_timeout` only 5s, so set `kill_signal="SIGTERM"` and `kill_timeout=15` (the process force-exits at 10s); point the service HTTP check at `/readyz` and any machine/liveness check at `/healthz`; run the migration runner as a one-shot `release_command` before cutover (its advisory lock also guards concurrent runs).

## Consequences

Simple deploys and a reachable staging early (front-loaded per the V1 plan). Staging binds to the Neon demo DB; a separate limited runtime role is used. Open: Fly region, exact pool sizing against Neon's direct-connection ceiling (revisit with the pooler decision #13, deferred), and whether the worker (notifications/exports) later runs as a second Fly process. CI/CD deploy pipeline is #40; restore/rollback rehearsal is tracked for P4.

## Proposed amendment for #40

Run migrations from the protected GitHub `staging` environment with a separate database owner credential. Run a read-only migration ledger check as the Fly release command. Fly release Machines inherit the app's secrets, so keeping the migration credential in GitHub limits the Fly runtime to its non-owner role. The database can advance before a failed Fly release, so migrations must remain compatible with the version already serving staging. See the [staging runbook](../releases/staging.md) and [Fly release command reference](https://docs.fly.io/reference/configuration#run-one-off-commands-before-releasing-a-deployment).

## Reference
[Fly.io Node](https://fly.io/docs/js/) · [Neon connection pooling](https://neon.com/docs/connect/connection-pooling) · [node-postgres pooling](https://node-postgres.com/features/pooling)
