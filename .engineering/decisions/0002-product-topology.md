# ADR 0002 · Product and repository topology

**Status** Council recommends. Head of Engineering approval pending for repository and architecture topology. Platform requirements and core-first sequence are user direction.

- **Parent:** one mobile app identity for iOS and Android. React Native with Expo development builds is approved for the first implementation. Parent carries no crew tracking permission.
- **Crew:** one mobile app identity, Android first. Crew iOS is a stretch for the end of week two, using the same app identity and server contract. At midpoint, assess customer need, Android evidence and iOS device/distribution readiness. Kotlin is approved for Android Crew. A shared shell with a native capture adapter is viable if iOS follows immediately.
- **Admin:** one web app for planning and live operations.
- **Backend:** one modular application. Launch with an API process and one PostgreSQL system of record. Run a separate worker entry point for durable async jobs when needed. Deploy API and worker independently from the same codebase. Keep ingestion, live reads and historical projections as separate module boundaries. Use stable event contracts for module consumers. Enforce tenant and actor scope on reads, writes and background processing.
- **Repo:** create one private product monorepo named `traqbus/traqbus`. Keep app signing and deploy targets distinct. Place docs, design sources, fixtures and CI next to implementation. Future `traqbus/build-notes` is optional for approved public stories. Create standalone open-source repositories only when a project is selected for publication.

## Recorded vote

| Voter | Ballot | Reason and reconsideration |
|---|---|---|
| Architecture and scale | Approve | Shared contracts fit two human builders. Split runtimes when measured contention defeats agreed budgets and tuning. Split repositories when ownership or access needs justify it. |
| Frontend and UX | Approve | Parents, crew and dispatch have distinct daily tasks. Share tokens and status language. Revisit the shell if real workflows require switching roles in one app. |
| First principles | Approve with condition | Parent iOS is critical. Pull forward crew iOS only if a named buyer needs it and Android tracking/isolation evidence is green. Review and sanitize anything published. |

Result: 2 approvals, 1 conditional approval. No dissent recorded. This ballot concerns topology and release sequencing. Exact frameworks, providers, workload thresholds and safety boundaries require their own ballots.

## Repository and deployment boundaries

A monorepo groups source and review. Microservices separate runtime ownership, deployment and failure boundaries. These decisions are independent. One repo lets the two builders review a change to trip semantics with its migration, HTTP contract, client changes and tests in one PR. The clients still sign and release independently.

Multiple repos would make sense if a component needed a distinct access boundary or an independently owned release contract. Separate services would make sense if a workload needed independent scaling or isolation after tuning. The first candidates are GPS ingestion and live viewer fan-out. Their boundaries should follow measured contention, recovery requirements or operational ownership. A shared repo supports those later runtime splits.
