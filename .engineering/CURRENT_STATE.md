# Current state

**Active milestone** Core-first greenfield Traqbus, with a two-week release target. Parent iOS and Android, Crew Android and Admin web are required. Crew iOS is a stretch. Five modules follow the core. Banasthali's separate Expo pilot informs requirements. DPS Jaipur is a potential field pilot independent of internal validation.

**Team and scale** Founder and one collaborator, supported by Codex and Claude. Forecast 100, 200 and 1,200 cumulative schools at months 3, 6 and 12. See [workload and test model](SCALE.md).

**Last verified** PR #10 (feat/postgres-trip-api) merged to main with a green PostgreSQL 18 CI gate (typecheck, three domain tests, full two-school integration). An independent eight-specialist council reviewed the trip slice and dev transport for architecture and scale: 6 conditional, 2 request-changes, 0 oppose, with the strong tenant-isolation/idempotency foundation affirmed. A local postgres:18 probe showed the per-fix-per-commit ingest path saturates near 500 fixes/s (lock is not the bottleneck; batching is the lever). Backlog filed as issues #11-#23, tracked in #24; open decisions in discussion #25.

**Next action** Founder to review the C4 model and the backlog before heavy code work. Then, in gate order: pilot blockers (#16 identity + DB role, #17 hosted process, #18 migrations+metrics, #19 rate limiting) and scale levers (#11 batch ingest, #12 read model, #13 pooler, #14 load evidence). feat/dev-trip-transport is paused pending rebase onto main and retarget. See the [C4 architecture model](diagrams/C4_ARCHITECTURE.md).

- [Core release scope](releases/sellable-pilot.md) · [Deferred modules](FUTURE_MODULES.md) · [Design workflow](DESIGN.md)
- [Find feature code](FEATURE_INDEX.md) · [Decision index](decisions/README.md) · [Session startup checklist](RESUME.md)
- [Council ballots](COUNCIL.md) · [Engineering references](RESOURCES.md) · [Private GitHub workflow](releases/github-workflow.md)
- [Product direction](PRODUCT_DIRECTION.md) · [Blogs and streams](PUBLISHING.md)
- [Founder learning guide · diagrams, hand threat models, writing and streams](LEARN_AND_BUILD.md)
- [Founder and Claude handoff · code tour, ORM rationale and local runs](HANDOFF.md)
- [C4 architecture model](diagrams/C4_ARCHITECTURE.md)

## Repo status · handoff (for a fresh Claude or Codex session)

Start in the nested `traqbus/traqbus/` checkout (that is the git root; the outer folder is stale staging). Read this file, HANDOFF.md, and the C4 model, then pick an issue.

| Branch | State |
|---|---|
| `main` (541a62d) | PR #10 merged: dated-trip HTTP handler + PostgreSQL store + CI gate. |
| `docs/council-review` | PR #26 open — review artifacts (C4 model, ADR 0004, review-independence). Carries the latest version of this file. |
| `feat/dev-trip-transport` | Paused. Node HTTP bridge (`apps/api/src/http-server.ts`) + loopback tests, stacked on the old postgres head. Needs rebase onto `main` and retarget before its PR. |
| `feat/postgres-trip-api` | Merged into main; safe to delete. |

Backlog from the council review: issues #11-#23, tracking #24, open decisions in discussion #25. Ingest probe (local postgres:18): per-fix-per-commit saturates near 500 fixes/s; batching (#11) is the lever, the row lock is not the bottleneck.

Next action, in gate order: pilot blockers #16 (identity + runtime DB role), #17 (hosted process), #18 (migrations + observability), #19 (rate limiting); then scale levers #11 (batch ingest) and #12 (latest-location read model). Settle the #11/#12 contracts before the mobile queue hardens the per-fix shape.
