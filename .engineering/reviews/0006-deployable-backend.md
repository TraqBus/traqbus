# Deployable backend · review record

PR #79, issues #37/#38/#39. Candidate `95a39e3`, fixed `f090d1a` + hygiene, base `main`.

Composition root (`main.ts`), OIDC auth seam (`auth.ts`, role resolved from the DB), migration runner (`scripts/migrate.mjs`). ADRs 0005 (identity) / 0006 (hosting). First PR run under the new standing rule: every agent web-searches current sources and cites them.

| Reviewer | Round 1 | Verification |
|---|---|---|
| Security | Conditional | Approve |
| Backend | Conditional | — |
| Infra/SRE | Conditional | — |
| QA | Request changes | Conditional (hygiene only) |
| First principles | Conditional | Approve |

Fresh read-only reviewers; independent; web-sourced. Findings and resolution:

- **Pin `algorithms:['RS256']`** (RFC 8725) — done. **Clerk default token has no `aud`** (web-caught showstopper) — `aud` made optional, `azp` verified against `OIDC_AUTHORIZED_PARTIES`; oidc mode now refuses to start without one of them.
- **Multi-role collapse** (`ORDER BY role LIMIT 1`) — the client carries the acting role (`traqbus-role`); `resolveActor` matches exact `(school, user, role)`, so a parent-who-is-also-crew works and cannot escalate.
- **Fail-closed `AUTH_MODE`** — unset refuses to start (no silent fixture default).
- **Migration runner** — advisory lock for concurrency, `--through` bounds `--baseline`.
- **Shutdown** — `pool.end()` also on the force-exit path; Fly `kill_timeout`/health-check wiring recorded in ADR 0006 for #40.
- **Tests** added: expired/bad-signature/wrong-issuer/missing-sub/azp, readyz-503-when-down, real ordering, baseline, rollback. Temp-dir cleanup added.
- Deferred (forward, non-blocking): per-client sign-in smoke test + a "role-not-held vs unauthenticated" log field → client tickets #45-47; Neon cold-start readiness retry → #40.

Checks: typecheck, 3 unit, 13 integration green locally on postgres:18 and in GitHub CI. Fly deploy artifacts (Dockerfile/fly.toml) are #40. Does not merge — Head of Engineering merges.
