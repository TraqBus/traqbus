# Dated-trip discovery · review record

PR #85. `GET /v1/trips?serviceDate=` so clients find the day's trip before invoking the per-trip endpoints. Ported onto current main from Codex's `feat/dated-trip-discovery` (which was branched pre-#84), then taken through the full council loop. Web-search rule in force.

| Reviewer | Round 1 | Verification |
|---|---|---|
| Security | Approve | — |
| Database | Approve | Approve |
| First principles | Conditional | Approve |
| QA | Conditional | — |

Findings and resolution:

- **Guardian trip×student fan-out + leaky nullable `studentId`** (first-principles, database, QA): reshaped `listForDate` to `GROUP BY` the trip with `array_agg(... ) FILTER (WHERE ... IS NOT NULL)` → one row per trip with a uniform `studentIds: string[]` (empty for dispatcher/crew, the aggregated sorted links for a guardian). OpenAPI + TRIP_SLICE updated to match.
- **Thin negative coverage** (QA): added a dedicated `trip-discovery.test.mjs` exercising the full matrix — dispatcher/crew/guardian scoping, the two-student fan-out collapse, revoked member (401), unassigned crew (empty), role-not-held (401), empty date, and roster-gates-visibility (a link to an off-roster student surfaces nothing). The shared suite adds the reshaped shape, unassigned-crew, missing/multiple-serviceDate 400, and a revoked-crew discovery assert against the SQL `revoked_at` guard.
- Deferred-scale (security, database): a `trips(school_id, service_date)` index and list pagination — noted on #22, not pilot-blocking.

Tenant isolation and least privilege affirmed: role resolved from the DB, the OR-filter is safe-by-construction (PK-pinned role), no cross-school or cross-guardian leak, `serviceDate` parameterized and single-valued. Checks: typecheck, 3 unit, 15 integration green locally on postgres:18 and in CI. No remaining actionable change. Does not merge — Head of Engineering merges.
