# Traqbus engineering

Read [.engineering/CURRENT_STATE.md](.engineering/CURRENT_STATE.md), then open only the records relevant to the task. [MASTER_CHARTER.md](.engineering/MASTER_CHARTER.md) governs decisions. AGENT.md is the original brief.

Work solo by default. For a council review, delegate targeted independent questions to the relevant specialists, usually one or two. Give each explicit file scope and ask for short evidence-backed findings. Avoid rereading the full atlas or repeating proposals across files.

Separate proposed, approved, and verified behavior. The user is Head of Engineering and approves high-impact decisions. Update the relevant decision, contract, or diagram with the change. Report checks actually run.

Research before prototyping. Reuse existing decisions, then use the relevant entries in [.engineering/RESOURCES.md](.engineering/RESOURCES.md). Prefer official constraints, maintained source code, and first-party production evidence. Start with two or three sources, stop once the decision is supported, and expand only for a material gap or conflict. Record the finding, its applicability, and the remaining uncertainty once. Run local experiments only for unresolved Traqbus-specific questions and verify the integration we actually ship.

Preserve continuity using [.engineering/RESUME.md](.engineering/RESUME.md). Update current state before handing work back. Use the [feature index](.engineering/FEATURE_INDEX.md) to locate code and the [decision index](.engineering/decisions/README.md) to recover rationale. Run the [first-principles review](.engineering/reviews/FIRST_PRINCIPLES.md) at release checkpoints.

At session start, open .engineering/RESUME.md after CURRENT_STATE and execute its startup checklist. If a runtime has failed to load repo instructions on a prior session, confirm active repo scope and identify any missing files before proceeding. For decisions that need council review, use the recorded ballot in .engineering/COUNCIL.md and include the first-principles specialist.

Use a feature branch and a pull request for changes to the shared repository. Push feature branches and open PRs against the default branch. Direct pushes to the default branch require explicit authorization.

When preparing or fixing a PR, run the [independent review loop](.engineering/reviews/REVIEW_LOOP.md) automatically. Use fresh read-only reviewers, collect their votes before providing feedback, fix findings and repeat on the new candidate. First principles participates in every round.

For substantial increments, use focused specialists for implementation or tests where ownership can be isolated. Keep independent reviewers fresh and run the repository review loop. Check the relevant security, data, reliability, mobile and usability boundaries as applicable. Start with local decisions and references, then consult a small set of official upstream or first-party sources for the question at hand. Record the conclusion and link, and run checks where the sources cannot establish TraqBus behavior.
