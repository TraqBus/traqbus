# Engineering council

Ask for a role by name, for example “Have mobile-architect review ADR 0001 for missing device tests.” For a council decision, specify the question and the evidence deadline. For parallel implementation, specify the shared contract, owner and exclusive paths for each worker. For an independent review, ask the specialist to return findings without editing.

| Ownership | Roles |
|---|---|
| Coordination and engineering memory | chief-architect, engineering-governance |
| School workflows and admin experience | product-domain-architect, frontend-architect |
| Apps, API, data and tracking | mobile-architect, backend-architect, database-architect, realtime-architect |
| Trust and reliability | security-architect, infrastructure-sre, qa-architect, performance-engineer |

Both tools use the same engineering records. Claude Code profiles live in `.claude/agents/`. Codex profiles are staged in `.engineering/codex-agents/` because `.codex/` is read-only in this workspace. In a writable checkout, copy those TOML profiles to `.codex/agents/` to enable native discovery. In the meantime, use the staged profile as a scoped brief for a regular subagent when delegation is available. Native profile discovery was not runtime-tested.

[Codex subagent format](https://learn.chatgpt.com/docs/agent-configuration/subagents) · [Claude Code subagent format](https://code.claude.com/docs/en/sub-agents)

Use `first-principles` for independent checkpoint reviews. Follow the cadence and question format in [First-principles review](reviews/FIRST_PRINCIPLES.md).

## Recorded ballots

For a consequential decision, identify the affected domains and invite one independent voter per material concern. Include the first-principles specialist in every ballot. Batch a short common brief with options, constraints and the decision deadline. Each voter returns approve, conditional, or oppose, plus a reason and the evidence that could change the vote. Record named votes, conditions and dissent in the ADR. The coordinator summarizes the result. The Head of Engineering decides on consequential changes. Reopen a ballot when evidence materially changes.
