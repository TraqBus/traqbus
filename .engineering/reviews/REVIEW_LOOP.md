# Independent review loop

Run automatically when an agent is asked to prepare or fix a PR. Use the agent runner in the current session. CI runs deterministic checks separately.

1. Freeze the review target. Record the base and candidate commit, the acceptance contract, and the checks the candidate must pass.
2. Pick a fresh read-only specialist for each material boundary. Include first principles and QA. Give every reviewer the same commit range and acceptance references, plus their domain. Use a fresh context and omit the coordinator's verdict, expected fixes, earlier ballots, and other reviewers' feedback. Reviewers report independently to the coordinator and return Approve, Conditional or Request changes with file/line evidence. Missing votes keep the review open.
3. Collect every vote before synthesizing or sending feedback. Record dissent and distinguish verified facts, findings, and checks that did not run. A coordinator cannot substitute a vote for an independent review.
4. Fix actionable findings on the feature branch, rerun relevant checks, then repeat from step 1 on the new commit with fresh reviewers. Re-review the entire PR, including the new changes. An actionable finding remains open until a subsequent reviewer verifies it or evidence resolves it. Pause for the Head of Engineering when a finding requires a new product or security decision.
5. Finish only when all reviewers report no actionable change and the required checks pass. If access, CI or tools block verification, record the branch and outstanding gate. A local result cannot stand in for a remote check. The loop does not merge PRs.

Keep the PR decision or review record concise. Include the candidate commit, roles and votes, findings with their resolution, and remaining external gates.

## Reviewer independence · avoiding agreement bias

A council that agrees on everything has told you nothing. Reviewers converge on approval when they share context, see the proposal framed as finished, or are asked only "is this ok." Counter it deliberately:

- **Isolate every reviewer.** Spawn each in a fresh context. Never show a reviewer the coordinator's view, the author's intent as settled, earlier ballots, or another reviewer's findings. Shared context manufactures false consensus. Collect all votes before any synthesis or feedback.
- **Scope one boundary each, and make them disjoint.** Give each reviewer a distinct lens (one owns transactions, one owns tenant isolation, one owns freshness, one owns capacity) with the exact files. Overlap breeds the same finding five times; disjoint lenses surface five different ones.
- **Frame adversarially, not for approval.** Ask "where does this break, and under what load or input," not "does this look good." For a claim that must hold, assign reviewers to *refute* it and default to rejected when unsure. Require a majority to refute before a finding dies.
- **Demand evidence, forbid vibes.** Every finding needs file:line (or "absent") plus the concrete failure condition. A vote with no evidence is not a vote.
- **Force a real verdict and separate the axes.** Require Approve / Conditional / Request-changes with reasons, and make reviewers separate correctness bugs from won't-scale concerns from style — collapsing them hides the ones that matter. Also ask explicitly what is genuinely solid, so praise is specific rather than reflexive.
- **Anchor to the contract and the numbers.** Point reviewers at the acceptance contract and the scale targets, not the diff alone, so judgment is measured against the job, not the author's framing.
- **Preserve dissent.** When two reviewers disagree, record both and resolve with an experiment or evidence (a probe, an EXPLAIN, a load run) rather than averaging votes. The disagreement is the signal.

Record the technique in each reviewer's standing brief (the Codex/Claude profiles in `.claude/agents/` and `.engineering/codex-agents/`) so independence is the default, not something re-specified per review.

## Standing rule · every agent self-learns and searches for current sources

Every agent — reviewer, implementer, or planner — must, each time it is invoked:

- **Search the web for current, authoritative sources** on its task before concluding: official docs and changelogs, maintained source, and first-party production evidence, preferring the most recent (libraries, platform behaviour, and security guidance drift). Treat local decisions and `RESOURCES.md` as the starting index, then confirm against upstream. Do not rely on training-cutoff memory for anything versioned or security-sensitive.
- **Cite what it used** — link the source at a version/tag/date, state its applicability to TraqBus, and note the remaining uncertainty once (per the charter's research sequence). A claim about platform or library behaviour needs a platform/library source.
- **Self-learn and carry it forward** — end with a one-line "what I learned this round" and, when a finding changes how we should work or what a source says, propose the update to the relevant ADR, `RESOURCES.md`, or the agent brief so the next invocation starts from it. Knowledge the team keeps beats knowledge re-derived each time.

This is mandatory, not optional: an agent that reviews or builds without checking current sources has given a weaker answer. Keep searches tight (two or three sources, expand only on a material gap or conflict) so speed holds.
