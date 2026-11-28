# ADR 0001 · Starting architecture

**Status** Approved by the Head of Engineering for the first implementation. Expo development builds and React Native for Parent, Kotlin for Android Crew, React for Admin, and a modular TypeScript API with PostgreSQL. The full ballot is below. See [product and architecture review](../reviews/0002-product-and-architecture.md) for evidence and milestones.

| Boundary | Starting recommendation | Decision trigger |
|---|---|---|
| Crew | Android-first if pilot phones permit it. Prefer Kotlin if Android-only and tracking is the main native surface. If simultaneous iOS matters, evaluate shared UI over an existing native tracking core. | Get the phone/OS mix and confirm upstream lifecycle behavior against the trip policy. |
| Parent | Evaluate React Native/Expo for iOS and Android, or an authenticated mobile-web viewer if pilot distribution and notification needs permit it. | Confirm app install and notification expectations. |
| Admin | React web candidate. | Validate dispatch workflow and team familiarity. |
| Backend | One TypeScript modular API, PostgreSQL, separate worker when durable side effects arrive. NestJS is a candidate, not a prerequisite. | Existing team expertise and operational simplicity. Introduce PostGIS with spatial queries. |
| Maps and identity | Evaluate hosted tiles and identity for pilot speed, with contracts that keep the data and access model ours. | Route coverage, terms, privacy, recovery and operating cost. |

Start with sources and existing SDKs. Skip full framework comparison apps. Verify only the selected path’s unresolved device behavior and Traqbus contracts. Get system boundaries and pilot constraints approved before committing to the stack.

## Full council ballot

| Voter | Vote | Rationale and reconsideration trigger |
|---|---|---|
| Chief architect | Approve | Separate apps and one transactional backend fit the team. Revisit runtime boundaries after measured contention. |
| Mobile | Approve | Expo fits the two-platform Parent viewer and Kotlin controls Crew lifecycle. Verify signing and background recovery early. |
| Frontend and UX | Approve | Share status language and accessibility expectations across all three experiences. Revisit on usability or signing failures. |
| Backend | Approve | Transactions and unique event keys fit the shared trip contract. Test concurrent retries before splitting ingest. |
| Database | Approve | Use tenant-aware foreign keys and check isolation under the runtime role. Tune or partition with workload evidence. |
| Realtime | Approve | Start with scoped snapshots and separate latest location from historical replay. Revisit when viewer freshness requires it. |
| Security | Conditional | Require server-side relationship checks, tenant-aware constraints, a non-owner DB role and revocation verification. |
| SRE | Approve | Keep deployment simple. Verify signing, staging and restore. Reassess if measured load misses service objectives. |
| QA | Conditional | Require real-DB isolation, both Parent platform builds and Crew real-device lifecycle checks. Revisit on reproducibility failures. |
| Performance | Approve | Bound reconnect batches and measure freshness and backlog drain against the month-three workload. |
| Product and domain | Approve | Fits Parent, dispatch and Android Crew workflows. Review Crew iOS against buyer device inventory. |
| Governance | Approve | Version contracts and keep release evidence tied to decisions. Revisit if maintaining toolchains breaks reproducible delivery. |
| First principles | Conditional | Prove one trip across roles before polishing shells. Pull Crew iOS forward only with Android and Parent distribution evidence. |

**Result** 10 approve, 3 conditional, 0 oppose. Conditions carry forward as release and architecture checks. Exact runtime dependencies, production identity, hosting and measured capacity remain open.
