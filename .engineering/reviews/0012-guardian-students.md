# Guardian student list · review record

PR #86. `GET /v1/students` — the signed-in guardian's linked students, for the Parent app's child selection (#58). Web-search rule in force.

| Reviewer | Vote |
|---|---|
| Security | Approve |
| Database | Approve |
| QA | Conditional |

Fresh read-only reviewers, independent, web-sourced. Isolation affirmed: `actor` is a DB-resolved tuple with zero client-controlled filter reaching the query (the IDOR-avoidance pattern), guardian-only via `needRole`, revocation/removed-link drop access, `rosterNumber` exposure is fine per ADR 0003 (the guardian's own linked child). No duplicate rows (PK-unique join), tenant-safe double-`school_id` join.

Findings and resolution:

- **Zero-link guardian → `[]` untested** and **crew→403 untested** (QA, the two single-point-of-failure one-liners): added both to the discovery suite.
- **Defense-in-depth** (security): added `requireRole(actor, 'guardian')` inside `listStudentsForGuardian` for symmetry with the sibling read methods.
- **Sort stability** (database): `ORDER BY s.id COLLATE "C"` so ordering is byte-stable and immune to glibc/ICU collation drift (the earlier test flake class).
- Deferred: a `(school_id, guardian_id)` index on `guardian_links` for guardian fan-in at scale — noted on #22, not pilot-blocking. Cross-school isolation for this read is a suite-wide gap (single-school dedicated test); the query proves it structurally.

Checks: typecheck, 3 unit, 15 integration green locally on postgres:18 and in CI. No remaining actionable change. Does not merge — Head of Engineering merges.
