# Engineering charter

The Head of Engineering owns product scope, priorities, and consequential technical decisions. The coordinator owns integration, evidence, and delivery. The original brief is [AGENT.md](../AGENT.md).

| Risk | Workflow |
|---|---|
| Low · docs, isolated fixes, tests | Execute and verify |
| Medium · modules, endpoints, schemas, dependencies | Review with the relevant domain specialist before implementation |
| High · stack commitment, identity, tenant boundaries, location privacy, retention, destructive changes, production | Record alternatives and evidence in an ADR. Obtain explicit Head of Engineering approval before implementing |

For a feature, identify its owner, actors, data boundaries, failure behavior, and acceptance checks. Review only the changed boundaries. Separate capability entitlements from access control. Test realistic load and failures before making capacity or readiness claims.

For delegated implementation, assign each worker exclusive paths and publish the shared contract before work starts. The coordinator owns cross-module contracts and integrates and verifies the result. Request an independent, read-only review when an assumption has a significant consequence.

Use [TEMPLATES.md](TEMPLATES.md) on demand. Store decision rationale in ADRs and link to it from affected docs. Record implementation evidence once, near the feature or decision. Use diagrams for interactions and state, with editable sources beside previews when available.

Research sequence: repo evidence → official docs or upstream source → comparable production case → decision → targeted local verification. Use a specialist when an independent judgment changes the decision. Pass paths and a precise question instead of replaying repo history. A claim about platform behavior needs a platform source. A company case study supports only the workload and timeframe it describes. For code reuse, check the upstream licence, supported versions, maintenance and fit before adopting it.
