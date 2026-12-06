# 0014 — Parent mobile-web viewer (PR #88)

Second client panel. Guardian views one child's live bus freshness for a dated trip.
Branch `feat/parent-web`. Round-trip proven against a seeded API (children -> discovery -> snapshot = freshness:fresh).

## Council (fresh, independent, read-only; web-search rule applied)

- **frontend-architect — Conditional (approve-leaning).** Freshness UX is the strongest part
  and honestly labeled (`received Ns ago` = server-receive age, not map age). Two UX gaps:
  (1) no loading indicator on the initial children fetch; (3) the age line rendered even for
  completed trips. DEV-gate matches merged #87.
- **security-architect — Approve (no actionable findings).** Fixture headers are build-time
  dead-code-eliminated from the prod bundle (`import.meta.env.DEV`), backed by the server
  `NODE_ENV=production` fence — two independent fences. No XSS (React-escaped, no
  dangerouslySetInnerHTML). No client-side location caching/logging. Runtime deps are only
  react/react-dom. One non-blocking note: do not surface verbose API error bodies verbatim
  to guardians if the API ever returns them.
- **first-principles — Approve the direction.** Mobile-web Parent is legitimate P2 progress:
  it exercises the real guardian authorization path (SQL join on `guardian_links`) with
  server-computed freshness, and Clerk verifies the same backend JWT for SPA and Expo, so
  nothing in the flow is throwaway. Honest P2 status: the three-panel data flow is 2/3 proven
  through real auth; the remaining gap is (a) the Crew panel and (b) the native/deploy/Clerk
  shell. Next move: build Crew-web (the only panel that writes GPS) to close the loop, then
  force the native/deploy decision.

## Fixes applied (verification round)

- Added `childrenLoading` state; the child select shows "Loading children…" and is disabled
  during the initial fetch (frontend #1).
- Suppressed the "Last position received Ns ago" line when `freshness === 'completed'`, so a
  finished trip never reads as live (frontend #3).
- Added a guard-test: a completed trip renders "Trip completed" and no "received" age line.

Deferred as fair first-slice items: no map/dot (native Expo later), studentId shown instead of
child name (roster data limit), no auto-refresh/polling, the mount-effect race guard
(single-shot today; add when Clerk makes identity async).

## Verification

- typecheck clean; 8 tests pass locally.
- CI: `parent` (typecheck/test/build) and backend `trip-domain` green.

## Decision trigger (for HoE)

Per first-principles: if Crew-web closes the three-panel loop without surfacing a new server
contract, stop building web panels and force the native-build + deploy + Clerk decision.
