# Admin web app · review record

PR #87. First client panel: Admin web (React/Vite) — publish a dated trip + the trip board, wired to the real API with a fixture-auth dev shim. Web-search rule in force.

| Reviewer | Round 1 | Resolution |
|---|---|---|
| Frontend | Conditional | all fixed |
| Security | Conditional | all fixed |
| First principles | Conditional (direction) | round-trip proven |

Three fresh reviewers, independent, web-sourced. Findings and resolution:

- **Fixture-auth not production-safe** (frontend + security, the must-fix): gated `headers()` and the dev identity bar on `import.meta.env.DEV`, so Vite strips them from the prod bundle. Verified: `vite build` output contains **0** occurrences of `x-test-user`. A comment is not a control; this is.
- **No loading state** (frontend): `publishing`/`loading` flags disable the buttons during in-flight requests (prevents double-publish) and show pending text.
- **A11y** (frontend): always-mounted `role="status"`/`role="alert"` live regions, a table `<caption>` + `aria-labelledby`.
- **"Tests green" ≠ "panel works"** (first-principles, the real gap): every test mocked `fetch` and there was no dev proxy. Added a Vite `server.proxy['/v1']`, and **ran a real round-trip** — API booted in fixture mode on migrated+seeded Postgres: `POST /v1/trips` → 201, `GET /v1/trips?serviceDate` returns the trip, `GET /v1/students` returns the linked child. A byte crossed the boundary.
- CI hardened (`permissions: contents: read`, concurrency-cancel). npm-audit criticals confirmed dev/build-only (esbuild dev-server advisory), not in the shipped `dist` — noted, not addressed.
- Deferred: a dispatcher **fleet-snapshot endpoint** so the board can show per-trip freshness (fresh/stale/unavailable) — tracked as a follow-up; the board shows lifecycle status for this slice.

Checks: typecheck, 5 admin tests (jsdom/RTL), `vite build`, and a live API round-trip all green; CI `admin` + `trip-domain` jobs green. Does not merge — Head of Engineering merges.
