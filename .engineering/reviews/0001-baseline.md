# Initial engineering assessment

Historical bootstrap review. The [research-first review](0002-product-and-architecture.md) supersedes its framework-evaluation sequence.

**Evidence** The workspace has an 18-sheet proposed design, CSV coverage, and a blueprint. No app, migrations, build/test scripts, or deployed architecture were present. The current implemented architecture is a documentation workspace. The [system overview](../SYSTEM_OVERVIEW.md) links the target diagrams.

**Independent mobile review** Start with an Expo Android development build. Exercise capture and recovery on real phones before adopting a framework. Retain a narrow location-service boundary so Kotlin is a bounded fallback.

**Independent backend review** A modular monolith plus worker is the starting candidate. Commit before acknowledgement and deduplicate by a stable event ID. Historical GPS replay must preserve latest position and must never change attendance. Measure ingest and viewer fan-out before adding infrastructure.

| Boundary | Initial finding and proof required |
|---|---|
| Tenant and privacy | Scope requests, queries, worker jobs and subscriptions by tenant and authorized relationship. Evaluate database row policies with a non-bypass app role. Test revoked and reassigned access. |
| Configuration | Resolve entitlement and limits server-side alongside authorization. Keep tier names out of individual workflow rules. |
| Offline execution | Test duplicates, restart, lost acknowledgement, stale clients, route changes and trip closure. Keep stale location visible with its age. |
| Infrastructure | Begin with an isolated synthetic environment. Measure restore, retry/backpressure, bell-time peaks and replay bursts before defining pilot capacity. |
| Analytics | Document event definitions for punctuality, attendance and utilization before deriving reports. Verify definitions with school operations. |

**Product decisions** Confirm how push-only applies to authentication and whether SMS/WhatsApp remain deferred. Treat phone-based GPS and optional hardware attendance as separate scopes. Confirm which attendance capabilities are included versus sold as add-ons. The pasted priority legend does not associate priorities with individual features. Prices and pilot targets remain open.

**Approval still required** Pilot scope, stack selection, production identity, tenant/privacy controls, retention and hosting. Details and tests live in [ADR 0001](../decisions/0001-stack-evaluation.md).
