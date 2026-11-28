# ADR 0004 · Documentation cadence

**Status** Approved by the Head of Engineering. Supersedes the implicit per-step record habit.

## Context

The early engineering records were valuable for agent handoff, but the repo accrued a "Record …" commit per working step. On the trip slice, documentation and records outweighed shipped code (e.g. the transport increment was ~207 lines of code against a diff dominated by record files). The ratio taxes throughput and makes the real change hard to see in history.

## Decision

Stop writing a separate engineering-record commit per step. Keep only load-bearing records:

- **ADRs** for decisions with alternatives and consequences (`decisions/`).
- **One review record per PR** capturing candidate commit, roles, votes, findings and their resolution (`reviews/`), per the [review loop](../reviews/REVIEW_LOOP.md).
- **CURRENT_STATE / RESUME / HANDOFF** for continuity, updated at handoff — not per commit.
- **GitHub issues** for backlog and gated work; **discussions** for open questions. These replace narrative "next step" records.

Let git history and the diff carry the rest. Prefer a terse commit subject (per the repo's commit style) over a companion record file. When a change needs rationale a maintainer would not infer, put it in the ADR or the PR body, not a new doc.

## Consequence

Fewer files to keep in sync, a readable history, and records that are consulted rather than skimmed. Revisit if a cold resume ever fails for lack of a record — the test is whether a fresh session can continue from CURRENT_STATE + the active ADRs + open issues.
