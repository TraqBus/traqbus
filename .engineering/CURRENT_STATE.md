## 2026-12-09

- #114 routes/ETA, parts 1-3 merged: #144 (ADR 0010 proposed, migration 006, pure eta.ts), #145 (route API: versioned PUT, reassign, archive, per-student assignments; OpenAPI repaired after #135 corruption, tests/openapi.test.mjs guards it), #146 (evaluator every 10 s under advisory lock, trip_progress, bus_near outbox with stop-scoped audience, 3 min expiry, snapshot stop/eta).
- HoE decisions pending: ADR 0010 thresholds (5 min or 800 m closing, 1.3 detour); stop name in push title (lock screen, via Expo).
- Confirm device report cadence: alerts need a position under 30 s old (and captured under 2 min ago).
- Next: part 4 UI (admin route editor with copy-reversed, parent web + native stop and ETA with "location delayed" state, api-client types), then #94, #115, #116, #117, #118, #120, #102.

## 2026-12-08 late

- Merged: #140 website (audit overclaim removed, visible without JS), #142 GET /v1/me (memberships), #143 Clerk gate for admin/crew/parent (@clerk/react v6, memberships from /v1/me, school picker with keyed remount, config/failed/no-school notices, retry). #141 closed as superseded.
- Clerk activates only with VITE_CLERK_PUBLISHABLE_KEY; a prod build without it shows a config notice. API needs AUTH_MODE=oidc (see releases/staging.md).
- Deferred: re-check memberships after a mid-session 401 (with #134). Crew web panel stops GPS on school switch (native app unaffected).
- Next: #114 routes/stops/ETA, then #94, #115, #116, #117, #118, #120, #102.

# Current state

**2026-12-08 (evening): native apps, push, gateway, website.** Every PR got build, council review rounds, fixes, required CI (trip-domain, admin, parent, crew, crew-mobile, parent-mobile, website), then merge.
- #131: CI runs all checks on every PR. Branch protection needs GitHub Pro or a public repo (403), so the checks are not enforced by GitHub yet.
- #132: packages/api-client (AuthAdapter: bearer or fixture) and packages/capture.
- #133: identities table. The IdP subject maps to an internal user id, so an IdP switch is a row insert.
- #135: push backend. Transactional outbox, per-device deliveries, leased claims, Expo notifier, PUT/DELETE /v1/push-tokens. apps/api/runtime-grants.sql is the single grant source.
- #137: apps/crew-mobile (Expo SDK 58, Android). Background location foreground service, durable SQLite queue (packages/capture/durable.ts), serial chain, resume on launch.
- #138: apps/parent-mobile (iOS + Android). MapLibre with OpenFreeMap tiles (HoE decision pending), honest freshness plus client-side staleness, push registration and tap routing.
- #139: AIS-140 TCP gateway (apps/api/src/gateway, npm run gateway, scripts/ais140-sim.mjs). Hardened after 2 review rounds. The EPB layout is unverified until a vendor capture.
- #140 (open): apps/website, a Next 16 static landing page.
- Issues filed: #109 to #129 (pilot/later feature map), #134 (invite and claim flow), #136 (push receipts and pruning).

Needs the user:
- Clerk and Fly accounts (staging), an Expo account plus EAS projectId (real pushes and device builds), Google Play / Apple accounts.
- Domain and contact email for the website.
- The tile provider decision.
- Confirm the app ids tech.traqbus.crew/parent.
- GitHub Pro (or a public repo) for required checks.

Next: #93 Clerk gate on web plus native token source, #114 routes/stops/ETA (bus-near alerts), #94 admin vehicles/devices UI, #115 boarding, #118 design polish of the web panels, #102 Playwright E2E.

**2026-12-08: hardware ingestion + compliance positioning.** Merged:
- #91: client Clerk bearer seam.
- #92: hardware ingestion (ADR 0009). AIS-140/vendor devices push to /v1/devices/{id}/positions with a device secret, and each trip declares a phone or device source.
- #108: dependency-free load test. Pilot target met locally: 200 writes/s p95 18 ms, 1300 reads/s p95 14 ms, 0 errors.

Research is in ROADMAP.md (competitors, state compliance rules, differentiators). Also new: FAQ_DRAFT.md, TEST_PLAN.md and DEVICE_INGESTION.md. Roadmap issues are #93 to #107.

Pilot-critical next steps:
- #93 ClerkProvider gate (needs @clerk/clerk-react install approval).
- #94 admin vehicles/devices UI.
- #102 Playwright E2E.
- #99 compliance profile.
- #100 audit log.
- #97 incidents.
- #104 FAQ page.
- Staging flip (founder: Clerk + Fly accounts).

**Three-panel P2 flow complete (2026-12-07).** All three client panels are merged to main and the one dated trip flows end to end: Admin publish (#87) -> Crew GPS capture (#89) -> Guardian view (#88). Each shipped through the full review council with a verification round. A live round-trip over HTTP against seeded postgres proved it: dispatcher publish (201) -> crew start (captureSession) -> fixes recorded -> guardian snapshot `{freshness:fresh, receiveAgeMs:14}` -> discovery -> crew end (finalSequence matched) -> guardian `{freshness:completed}`. The Crew write-path survived an adversarial realtime review: a lost-ACK wedge (retry re-sampling a new coordinate onto a committed sequence) was found CRITICAL and fixed with a byte-identical latch + `flush()` drain before `/end` (ADR 0008, review 0015).

**Honest gap: everything runs on fixture headers, nothing is deployed.** The data+auth DATA flow is proven; the real AUTH flow is not. All panels authenticate with dev `x-test-*` headers gated on `import.meta.env.DEV` (stripped from prod bundles, verified 0 leaks). Clerk bearer verification (ADR 0005) has never executed against the running server, and the API is not deployed anywhere reachable. This is the P2 "one trip across panels" DATA milestone; it is NOT a shippable pilot yet.

**Decision point (first-principles, reviews 0014 + 0015, trigger fired).** Stop building web panels (a fourth would be motion, not progress). Next move: stand up hosted staging + real Clerk OIDC + Fly deploy to refute-or-confirm the one untested assumption, BEFORE the native Expo shell (which inherits the same verified contract). Founder-gated: the user must create Clerk + Fly accounts. Engineering can do without accounts now: `fly.toml` + Dockerfile, the Clerk OIDC middleware branch behind env vars, and an Expo simulator-only skeleton.

**Latest branch check (2026-12-02)** Local main was fast-forwarded to cached origin/main at `d88dba2`. That snapshot includes #79, #80, #81, and #82. #83 landed on `feat/staging-seed`; #84 carries those four smoke files to main. Cached origin/feat/staging-seed is at the conflict fix `3788915`. Live fetch and GitHub PR lookup remain blocked by DNS.

**Active milestone** Commercial V1 (sellable pilot), two-week target. Parent iOS+Android, Crew Android, Admin web required; Crew iOS a stretch. Scaling beyond ~month-12 is deferred. The full plan and the map of the whole repo: **[GitHub discussion #30](https://github.com/TraqBus/traqbus/discussions/30)**.

**Team and scale** Founder and one collaborator, with Codex and Claude. Forecast 100/200/1,200 schools at months 3/6/12. See [workload and test model](SCALE.md).

**Days 1–2** The API contract, two-school seed, and staging workflow are in cached main. Live deployment, real Clerk sessions, and client build and device evidence remain open.

**Day 3** Verify and merge #84 when ready. Run staging deploy, seed, and the hosted dated-trip smoke against dedicated test accounts. The `feat/dated-trip-discovery` candidate adds date-scoped discovery to let Admin, Crew, and Parent find the trip before invoking their existing endpoints. The next client increment should connect Admin publish, Crew start/end, and Parent view to these routes.

**Days 4–5** Bring up signed/internal Parent builds for iOS and Android and Crew for Android. Verify the same trip through the three client surfaces before expanding offline/device coverage. Keep onboarding and route/invitation PRs scoped separately.

- [Core release scope](releases/sellable-pilot.md) · [Deferred modules](FUTURE_MODULES.md) · [Design workflow](DESIGN.md)
- [Find feature code](FEATURE_INDEX.md) · [Decision index](decisions/README.md) · [Session startup checklist](RESUME.md)
- [Council ballots](COUNCIL.md) · [Engineering references](RESOURCES.md) · [Private GitHub workflow](releases/github-workflow.md)
- [Product direction](PRODUCT_DIRECTION.md) · [Blogs and streams](PUBLISHING.md) · [Founder learning guide](LEARN_AND_BUILD.md)
- [Code tour + run instructions](HANDOFF.md) · [C4 architecture model](diagrams/C4_ARCHITECTURE.md)
