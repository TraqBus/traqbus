# Session startup and handoff

1. Read AGENTS.md and CURRENT_STATE.md. Verify the workspace or checkout is Traqbus. Inspect branch/status if available.
2. Open the active release brief and most recent relevant ADR or feature-index entry. Verify whether each decision is directed, proposed, approved, or tested.
3. Check active work, owners, and blockers. State the next unchecked action in your opening update, then take it within the current request. Carry forward council ballots and release gates.
4. Before handing back, update CURRENT_STATE with the last verified result, next action and blockers. Update feature links and decision status only where changed. Commit docs with implementation in an authorized writable checkout.

This is a repo workflow. Automatic startup depends on the client loading the repo-scoped entry point. If it fails, start in the product checkout and say “Resume Traqbus from AGENTS.md, CURRENT_STATE.md and RESUME.md.” Keep these files and the active ADRs in the private repo to make another checkout resumable. A clean checkout should be used to verify startup after repo access is restored.
