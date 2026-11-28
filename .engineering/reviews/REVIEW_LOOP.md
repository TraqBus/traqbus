# Independent review loop

Run automatically when an agent is asked to prepare or fix a PR. Use the agent runner in the current session. CI runs deterministic checks separately.

1. Freeze the review target. Record the base and candidate commit, the acceptance contract, and the checks the candidate must pass.
2. Pick a fresh read-only specialist for each material boundary. Include first principles and QA. Give every reviewer the same commit range and acceptance references, plus their domain. Use a fresh context and omit the coordinator's verdict, expected fixes, earlier ballots, and other reviewers' feedback. Reviewers report independently to the coordinator and return Approve, Conditional or Request changes with file/line evidence. Missing votes keep the review open.
3. Collect every vote before synthesizing or sending feedback. Record dissent and distinguish verified facts, findings, and checks that did not run. A coordinator cannot substitute a vote for an independent review.
4. Fix actionable findings on the feature branch, rerun relevant checks, then repeat from step 1 on the new commit with fresh reviewers. Re-review the entire PR, including the new changes. An actionable finding remains open until a subsequent reviewer verifies it or evidence resolves it. Pause for the Head of Engineering when a finding requires a new product or security decision.
5. Finish only when all reviewers report no actionable change and the required checks pass. If access, CI or tools block verification, record the branch and outstanding gate. A local result cannot stand in for a remote check. The loop does not merge PRs.

Keep the PR decision or review record concise. Include the candidate commit, roles and votes, findings with their resolution, and remaining external gates.
