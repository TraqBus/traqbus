# Load tests (k6)

Pilot targets from [TEST_PLAN.md](../../.engineering/TEST_PLAN.md): about 200 device writes/s and
about 1,300 guardian snapshot reads/s, p95 under 300 ms, zero errors, and the database pool
below saturation. Issue #103.

| File | What it does |
|---|---|
| `seed-load.mjs` | Seeds N schools, each with buses (vehicle, vendor_feed device with a secret, crew, active device trip) and guardians (one student each). Writes `fixture.local.json` with device secrets and guardian targets. |
| `pilot.js` | k6 script. Two `constant-arrival-rate` scenarios: device ingest and guardian snapshot reads. Fails on p95 >= 300 ms, any non-2xx (429 included), failed checks or dropped iterations. |
| `pool-sample.mjs` | Samples `pg_stat_activity` once a second during a run and prints peak active connections against `PG_POOL_MAX`. |

## Rate limits

`apps/api/src/ingest-limits.ts` allows each device and each guardian 1 request/s (burst 30).
`pilot.js` walks through devices and guardians in turn and refuses to start if the rate per
subject would exceed 0.5/s, so the test measures capacity, not the limiter. For the full
target, seed at least 400 devices and 2,600 guardians. The pilot-realistic shape is 2,000
buses at 0.1/s each and 20,000 guardians at about 0.065/s each:
`SCHOOLS=100 BUSES_PER_SCHOOL=20 GUARDIANS_PER_BUS=10`.

## How to run

Use a disposable database with the migrations applied. The seed has no cleanup step.

```bash
# 1. Seed (table owner connection)
LOAD_DATABASE_URL=postgres://... SCHOOLS=100 BUSES_PER_SCHOOL=20 GUARDIANS_PER_BUS=10 \
  node tests/load/seed-load.mjs            # writes tests/load/fixture.local.json (gitignored, holds secrets)

# 2. API under test. Local example:
AUTH_MODE=fixture PORT=8080 DATABASE_URL=postgres://... npm start

# 3. Optional pool sampler, in parallel with k6 (duration plus a little)
LOAD_DATABASE_URL=postgres://... PG_POOL_MAX=10 SECONDS=330 node tests/load/pool-sample.mjs

# 4. k6 (defaults: 200 writes/s, 1300 reads/s, 5m)
k6 run -e BASE_URL=http://127.0.0.1:8080 tests/load/pilot.js
```

k6 env: `BASE_URL` (required), `FIXTURE` (default `./fixture.local.json`, relative to the
script), `AUTH` (`fixture` or `bearer`), `INGEST_RATE`, `READ_RATE`, `DURATION`, `MAX_VUS`.
No k6 installed? `nix run nixpkgs#k6 -- run ...` works.

### Auth

Devices always authenticate with their own secret. Guardians use `AUTH=fixture` (`x-test-*`
headers), which only works on a server running `AUTH_MODE=fixture`. Against an OIDC server use
`AUTH=bearer` and add a `token` field to every guardian in the fixture file, with each guardian
user id linked to that login in `identities`. Minting thousands of real IdP tokens is not
solved here; see the open decision in the PR.

## Results

### Laptop smoke run (not capacity evidence)

2026-12-15. One laptop (16 cores, 23 GB) ran k6 v2.4.0 (nixpkgs), one API process
(`AUTH_MODE=fixture`, `PG_POOL_MAX=10`, superuser role) and PostgreSQL 18 in Docker, all on the
same machine over loopback. Seed: 20 schools, 400 devices and active trips, 4,000 guardians.
60 s per run. These numbers show the scripts work; they say nothing about staging or production
capacity, because client, server and database shared one host and there was no network.

| Run | Ingest | Snapshot reads | Errors | Dropped | Peak active DB connections |
|---|---|---|---|---|---|
| Reduced (40 writes/s, 260 reads/s) | 2,401 req, p95 46.2 ms, p99 63.0 ms | 15,601 req, p95 2.6 ms, p99 3.2 ms | 0 | 0 | 5 of 10 |
| Target rate (200 writes/s, 1,300 reads/s) | 12,001 req, p95 2.6 ms, p99 4.4 ms | 78,001 req, p95 3.2 ms, p99 4.2 ms | 0 | 0 | 4 of 10 |

All thresholds passed in both runs. A sampled snapshot returned `freshness: fresh` with a
device-sourced position, so the reads exercised the real join, not an empty trip. The higher
ingest p95 in the reduced run is unexplained (it ran first, on a cold database); repeat runs
would tell whether it is warm-up.

### Laptop run at pilot size, with routes and alerts (not capacity evidence)

2026-12-20, same laptop and setup. Seed: 100 schools, 2,000 active trips, each on a 10-stop route, and
20,000 guardians, one phone each. Buses drive their route, so arrival times, bus-near alerts and the push queue all run.
Target rate (200 writes/s, 1,300 reads/s) for 2 minutes. Pushes go to the log, not to Expo.

| | Ingest p95 | Snapshot p95 | Errors, dropped | Oldest arrival time at the end | Alert to push, p95 |
|---|---|---|---|---|---|
| `PG_POOL_MAX=10` | 14.2 ms | 15.8 ms | 0 | 17 s | 7.7 s |
| `PG_POOL_MAX=20` | 9.4 ms | 11.9 ms | 0 | 13 s | 9.9 s |

Before this run the arrival-time pass used one connection and took about 23 s for 2,000 trips, and the push
queue moved 25 events a second against about 55 arriving. A fixed four connections for the pass, out of a
pool of 10, pushed request p95 past 600 ms. It now takes at most one in five of the pool.

A pass over 2,000 trips still takes longer than its 10 s tick, so a bus-near alert can be that much later. Past about
1,000 trips running at once, raise `PG_POOL_MAX` to 20 if the database allows it.

### Staging

Not run. Staging does not exist yet.
