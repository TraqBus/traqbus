# Release evidence ledger and go/no-go (sellable pilot)

The gate for the [sellable pilot](sellable-pilot.md) (#9). Each row records what was actually run, where, and when. Building something is not evidence; a passing run is. Statuses:

- **verified**: a check ran and passed, with a link to the run or PR.
- **local only**: passed on a developer machine, never in CI or on staging.
- **not run**: nothing has been run yet.
- **blocked**: cannot be run until the named dependency exists.

Update a row only with a link to the evidence. Last updated 2026-12-15.

## Ledger

| # | Gate item | Status | Evidence | Blocked on |
|---|---|---|---|---|
| 1 | Unit tests: trip transitions, dedupe, freshness | local only | `npm test` 61/61 on main 190080f; CI last green on #198 (6362c56) | GitHub Actions billing |
| 2 | Integration tests on a real Postgres: tenant isolation, retry, revocation | local only | `npm run test:integration` 90/90 on #199 head | GitHub Actions billing |
| 3 | Web app tests (office, crew, parent) | local only | vitest: admin 74, crew 27, parent 33; vite builds pass | GitHub Actions billing |
| 4 | Native apps typecheck | local only | `tsc --noEmit` in crew-mobile and parent-mobile | |
| 5 | E2E across the three web apps (#102) | not run | in progress | |
| 6 | Parent app on Android and iOS devices | not run | | Expo, Play and Apple accounts |
| 7 | Crew phone: screen lock, network loss and recovery, process restart, permission loss, tracking shutdown (#65, #77) | not run | | real Android phone, Expo build |
| 8 | Push delivery and panic lock-screen alert | not run | | Expo push credentials, real phones |
| 9 | Native sign-in against real Clerk | not run | | Clerk production instance with India SMS |
| 10 | k6 at bell-time load and reconnect bursts (#103) | not run | | staging |
| 11 | Deploy to staging (#40) | not run | | Fly and Neon accounts |
| 12 | Restore and rollback rehearsal with RPO and RTO (#73) | not run | | Neon |
| 13 | Health, metrics and alerts (#74) | not run | | staging |
| 14 | Location purge scheduled (#107) | not run | script and tests merged (#196) | Fly; retention period is an HoE decision |
| 15 | Privacy and revocation end to end (#70) | partial | integration tests cover read revocation; live subscription not covered | |
| 16 | Security alerts on GitHub | verified | the earlier batch was fixed; dependabot PRs 187-190 open | |
| 17 | Hindi copy reviewed by a native speaker | not run | | reviewer |
| 18 | State bus rules checked for Delhi, Haryana, Odisha (#105) | not run | | |
| 19 | One real school day (#78) | not run | | items 6 to 11 |

## Go/no-go checklist

Go needs every line ticked, each with a link from the ledger. The Head of Engineering signs.

- [ ] Rows 1 to 4 green in CI on the release commit, not only locally.
- [ ] Row 5: E2E passes in CI.
- [ ] Rows 6 to 9: one Android crew phone and one parent phone on each platform pass the device checks on a production-like build.
- [ ] Row 11: staging deployed from the release commit, migrations applied, smoke trip run (`scripts/smoke-staging-trip.mjs`).
- [ ] Row 12: a restore was rehearsed and timed; the rollback steps are written down.
- [ ] Row 13: someone is paged when the API or the database is down.
- [ ] Row 14: purge scheduled with the approved retention period, and the website text matches it.
- [ ] Open HoE decisions in the ADRs are decided or accepted as pilot risk: 0009 (limits), 0011 (panic response), 0014 Q1 and Q3 (sign-in), 0015 open items, 0016 (VAHAN).
- [ ] The pilot school has been told what panic alerts do and do not do ([sellable-pilot.md](sellable-pilot.md#panic-alerts-what-the-pilot-school-must-be-told-adr-0011)).
- [ ] A named person answers support calls during the pilot's first week.

Decision: ______ (go / no-go)   Signed: ______ (Head of Engineering)   Date: ______
