# 0015 — Crew mobile-web console (PR #89)

Third client panel. The only panel that WRITES GPS: the driver starts a trip, streams
location fixes, and ends it. Completes the P2 three-panel data flow. Branch `feat/crew-web`.

A live round-trip over HTTP against seeded postgres proved the full loop before review:
dispatcher publish (201) -> crew start (captureSession) -> 2 fixes recorded -> guardian
snapshot `{freshness:fresh, latest.sequence:2, receiveAgeMs:14}` -> discovery shows the active
trip -> crew end (finalSequence=2) -> guardian snapshot `{freshness:completed, latest:null}`.

## Council (fresh, independent, read-only; web-search rule applied)

- **realtime-architect — Request changes (CRITICAL, fixed).** The sequencer bound a sequence
  number at assignment but re-sampled a NEW coordinate on retry. With at-least-once ingest, a
  lost ACK (server committed the row, response dropped) meant every later position retried the
  same sequence with different content -> permanent 409 "Conflicting location retry" -> the trip
  wedges and can never be ended. Fix: latch the exact `{sequence, point}` on failure and resend
  it byte-identically until it succeeds; only sample fresh once committed advances.
- **mobile-architect — Conditional.** (1) End-during-in-flight-send race: `end()` read
  `committed` before an in-flight fix incremented it, so `finalSequence` could be one short ->
  409 "does not match committed fixes". (2) No `timeout` in PositionOptions -> silent GPS stall.
  (3) Screen-lock / backgrounding is a spec-level foreground-only limit that was unnamed and
  unmitigated. (4) No durable dead-zone queue — a fair, documented first-slice deferral.
- **first-principles — Approve the direction.** The decision trigger from 0014 FIRED: Crew closed
  the three-panel loop with ZERO server changes (`git diff main...feat/crew-web` outside
  `apps/crew`/`.github` is empty) on the already-shipped contract. P2's data flow is done; P2's
  AUTH flow is still fixture headers — Clerk bearer verification has never run against the server.
  Next move: stop building web panels; stand up hosted staging + real Clerk OIDC + Fly deploy to
  refute-or-confirm the one untested assumption (ADR 0005 bearer verification), BEFORE the native
  Expo shell (which inherits the same verified contract). Founder-gated: Clerk + Fly accounts.

## Fixes applied (verification round)

- `capture.ts`: latch the pending `{sequence, point}` on failure; resend it byte-identically
  (idempotent at-least-once retry) — fixes the realtime CRITICAL wedge.
- `capture.ts`: added `flush()` — drains an in-flight send and resends a latched failed fix so
  `finalSequence` matches the server's count/max; `end()` calls it before `/end` (mobile #1).
- `App.tsx`: added `timeout: 20000` to PositionOptions and a distinct TIMEOUT message (mobile #2).
- `App.tsx`: Screen Wake Lock on start (re-acquired on `visibilitychange`, released on stop) plus
  an on-screen foreground-only caveat; scoped in ADR 0008 (mobile #3).
- Tests: added idempotent-retry (resend same content, ignore new sample), `flush()` drain, and
  `flush()` latched-resend cases. 13 tests pass; typecheck clean; `dist` bundle has 0 fixture
  headers.

Deferred (named): durable offline/dead-zone fix buffering, and durable background capture — both
to the native shell (ADR 0008). Single service date.

## Decision for the Head of Engineering (founder-gated)

Per first-principles, the three web panels prove the data+auth DATA flow but all run on fixture
headers. The recommended next move is hosted staging + real Clerk OIDC on Fly (not native yet).
Engineering can prepare `fly.toml`/Dockerfile/Clerk middleware branch and an Expo simulator
skeleton now; the live flip needs the founder's Clerk + Fly accounts.
