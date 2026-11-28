# GitHub kickoff records

Target repository: TraqBus/traqbus. Check private visibility and enabled Discussions/Issues before creating records. Each title is a dedupe key. Create in the requested order, then link issues to the milestone and discussion. No remote objects verified yet.

## Discussion · Commercial v1 kickoff: school onboarding and core trip

TraqBus hosts the platform and provisions school tenants and bus allowances. Schools verify their rosters and guardian links; TraqBus handles assisted onboarding and invite delivery. The council recommends separating paid buses, physical trip capacity and guardian access. The Head of Engineering approved this ownership and capacity model in ADR 0003. The identity provider and federation implementation are open. Scope is Parent iOS/Android, Crew Android, Admin web and a shared modular API. The first vertical slice is publish → start → watch → disconnect → recover → end. The five business modules follow the core.

## Issues

1. **Approve core topology and establish CI/staging** · Record runtime decisions and ship repeatable checks with synthetic fixtures.
2. **Set up Parent iOS/Android signing and internal distribution** · Verify team access and install an internal build on each platform.
3. **Provision school tenants and delegate school administration** · Create tenant and initial verified admin, capture bus allowance and test provider/school separation.
4. **Link guardians through school-approved invitations** · Support recipient-bound redemption, multiple guardians per rider, tenant isolation and revocation. Prototype assisted roster import preview.
5. **Publish a dated route and enforce assignment capacity** · Draft, assign and publish a run with ordered stops and enforce configured vehicle capacity.
6. **Record the crew trip and recover offline GPS** · Prove idempotent start/end, durable replay, monotonic live position and shutdown at closure.
7. **Ship Parent Today and Admin live operations** · Show authorized trip/stop and age; include stale, unavailable and recovered states. Review UX with accessible prototypes.
8. **Validate core release gates** · Execute unit, real-DB integration, E2E, real-device and k6 staging checks, plus deploy/restore/rollback rehearsal.

## Milestone · Commercial v1 core

Two-week release target; set actual due date against the agreed kickoff. Attach all eight issues and link the discussion. Exit with signed Parent iOS/Android and Crew Android builds, working Admin, and reproducible core release evidence. Crew iOS is a midpoint decision.
