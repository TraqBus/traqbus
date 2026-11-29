# ADR 0006 · Hosting and runtime

**Status** Approved by the Head of Engineering.

## Decision

Run the API as a **long-lived Node process on Fly.io**, with **Neon** as the database (unchanged). The process is the composition root (`apps/api/src/main.ts`): it builds the pool from env, wires the OIDC `authenticate`, mounts the trip handler behind the Node HTTP bridge, and serves `/healthz` (liveness) and `/readyz` (DB reachable). Graceful `SIGTERM`/`SIGINT` drains in-flight work and closes the pool.

A persistent process (not serverless functions) is required because the HTTP bridge and `pg` pool are long-lived; serverless would churn connections and break the socket model.

Config is env-only (`DATABASE_URL`, `PORT`, `AUTH_MODE`, `PG_POOL_*`, OIDC vars), supplied via GitHub Environments and Fly secrets ([ADR 0007]). The runtime connects under a **non-owner** DB role; `main` logs the role and refuses to start as a superuser in production.

## Consequences

Simple deploys and a reachable staging early (front-loaded per the V1 plan). Staging binds to the Neon demo DB; a separate limited runtime role is used. Open: Fly region, exact pool sizing against Neon's direct-connection ceiling (revisit with the pooler decision #13, deferred), and whether the worker (notifications/exports) later runs as a second Fly process. CI/CD deploy pipeline is #40; restore/rollback rehearsal is tracked for P4.

## Reference
[Fly.io Node](https://fly.io/docs/js/) · [Neon connection pooling](https://neon.com/docs/connect/connection-pooling) · [node-postgres pooling](https://node-postgres.com/features/pooling)
