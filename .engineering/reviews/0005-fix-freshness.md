# Guardian freshness · review record

PR #28, issue #15. Candidate `9f406ff`, fixed `22923e8`, base `main`.

Derive guardian freshness from a server `received_at`, not the device clock. Adds migration 002, computes a `freshness` enum + `receiveAgeMs` in `guardianSnapshot`.

| Reviewer | Round 1 | After fixes |
|---|---|---|
| Database | Approve | — |
| QA | Approve | — |
| Realtime | Conditional | Approve (verified) |
| First principles | Conditional | findings resolved/deferred |

Fresh read-only reviewers saw the diff and contract, not each other's votes. Findings and resolution:

- Negative age under non-monotonic `now()` → clamped with `greatest(0, …)` in the LATERAL.
- `ageMs` conflated health-age with map-age → renamed `receiveAgeMs`, with the blueprint's receive-vs-capture rule documented in the contract.
- Scheduled-trip snapshot untested → added (`{scheduled, unavailable, null}`).
- `NOT NULL DEFAULT now()` table rewrite on a populated table → noted in the migration, deferred to the migration runner (#18). Empty pilot table today.
- Threshold `STALE_AFTER_MS = 30s` is a placeholder → evidence task recorded on #14; the read-model relocation note recorded on #12.

Checks: typecheck, 3 unit, 3 transport, integration suite (fresh/stale/unavailable/completed) green locally on postgres:18 and in GitHub CI. No remaining actionable change. Does not merge — Head of Engineering merges.
