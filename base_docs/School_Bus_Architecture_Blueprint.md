# School bus platform: architecture and engineering blueprint

19 September 2026 · Version 0.1 · Proposed design, not a production certification

## 1. Decision summary

Build one multi-tenant product with three customer experiences: school administration, parents, and bus crew. Use a modular TypeScript backend, PostgreSQL/PostGIS, durable offline queues on phones, and explicit trip and attendance state machines. Separate application, worker and routing processes without splitting the domain into microservices.

Constraints: 3–4 founders; phone-based tracking; no hardware purchases; push notifications only; FOSS wherever practical. Preserve the feature roadmap, but release it in tested increments. No SMS OTP, WhatsApp, paid traffic feeds or runtime LLM is assumed. Existing software was not inspected; this document is a proposed baseline rather than a code audit. Tests below are specifications, not tests already implemented or passed.

The most consequential early work is an actual-phone tracking experiment, school workflow observation, and tenant-access testing. UI completeness is not sufficient evidence of readiness.

## 2. Scope and actors

| Module | Responsibilities |
|---|---|
| School and identity | Organisation, school, campus, academic session, holidays, memberships, roles, guardian links, invitations, recovery, CSV import |
| Transport planning | Versioned routes and stops, schedules, morning/afternoon stop assignments, capacity, substitutions, opt-in/out and change requests |
| Trips and telemetry | Scheduled trip instances, start/end, actual crew/bus assignments, GPS, stale-location detection, delays, deviations, idle and speed observations |
| Transport attendance | Expected roster, parent absence notice, boarding, alighting, exception resolution, corrections, QR and historical records |
| Communication and incidents | Push, broadcasts, preferences, durable inbox, emergency acknowledgement, incident photos, complaints and resolution |
| Fleet care | Staff/vehicle documents, expiry, pre-trip inspection, issues, maintenance and driver check-in |
| Reporting and optimization | Attendance/trip/delay/utilization reports, exports, performance definitions, routing proposals and configurable report filters |
| Platform operations | Onboarding, module entitlements, support access, device health, audit and operational dashboards |

Parents see their own linked children. Crew see assigned operational rosters. A transport administrator handles school exceptions. School owners control memberships. Organisation administrators see only explicitly granted schools. Platform support has no default unrestricted student-data access.

Driver and attendant use one crew application with different permissions. Checklists are operated by an attendant or by a driver while parked. The product cannot infer safe child handover from GPS or a QR scan.

RFID/NFC/biometric integrations remain roadmap adapters; they cannot be live attendance methods without compatible equipment. Exclude biometric collection from the initial implementation. External navigation opens a maps app; embedded turn-by-turn navigation is a separate decision. SMS/WhatsApp are disabled, not silently substituted with a paid service.

## 3. Proposed stack and alternatives

| Layer | Decision | Why / constraint |
|---|---|---|
| Workspace | pnpm monorepo, TypeScript strict mode | Share API contracts and domain types, not database entities in clients |
| Admin web | React + Vite, accessible component primitives, TanStack Query | Internal dashboard does not require server-rendered SEO pages |
| Mobile | Two React Native apps: parent and crew; Expo development builds | Shared skills and UI packages; separate app permissions and release streams |
| Tracking | Native Android foreground-location capability behind a narrow module; SQLite local queue | Prove Expo Location on real phones first; if inadequate, implement the native service before adding features |
| Parent iOS | React Native with APNs through FCM | Driver iOS tracking is not presumed supported; admit it only after separate device tests |
| API | NestJS on an active Node LTS | Clear module ownership and test seams; familiar TypeScript ecosystem |
| Database | PostgreSQL + PostGIS | Transactions, constraints, spatial queries, telemetry partitions and tenant defence |
| SQL access | Kysely + reviewed SQL migrations | SQL visibility matters for RLS, PostGIS, partitions and bulk ingestion; no second ORM |
| Identity | Self-hosted Keycloak, OIDC Authorization Code + PKCE | Mature credential/MFA lifecycle; adds a service to operate and budget |
| Jobs | pg-boss + transactional outbox | Reuses PostgreSQL, reducing operational components; job load must be isolated from GPS workloads |
| Live fan-out/cache | Valkey, non-authoritative | Use for multi-instance fan-out and latest-location cache, never as the only record of attendance |
| Realtime transport | HTTPS for writes; WebSockets for live viewing | Mobile retry/batch semantics are explicit; no MQTT broker needed initially |
| Maps | MapLibre; regional pre-generated vector tiles via object storage/CDN | Map renderer, map data and tile hosting are distinct components |
| Routing / ETA | OSRM with a bounded regional extract; own progression/history ETA | No assumption of live traffic; retain a provider interface |
| Optimization | OR-Tools in a bounded Python job | Separate process because solver work must not block API/ingestion |
| Files | S3-compatible storage interface, purchased object storage initially | FOSS preference does not justify operating distributed storage for a small fleet |
| Deployment | Containers, Docker Compose per host, Ansible, Caddy TLS | Reproducible small deployment; no Kubernetes prerequisite |
| Observability | OpenTelemetry, Prometheus/Grafana, structured capped logs | Inspectable metrics, traces and operational alerts |
| Backups | pgBackRest WAL archival + encrypted off-server backups | Recovery must be measured by a restore drill |
| Tests | Vitest, Testcontainers, Playwright, Maestro, k6, native Android instrumentation | Real database/phone tests where mocks cannot reproduce behaviour |

Version policy: pin a tested compatibility set and container digests when scaffolding. Record Node/PostgreSQL/PostGIS/React Native/Expo/MapLibre compatibility in an ADR. Do not use floating `latest` tags. Check maintenance, licence and security status of exact selected releases; retain notices and produce an SBOM. This document does not claim every named package has been audited.

Key alternatives: Traccar is worth a bounded evaluation for future device protocols, but adopting its entire data/permission model now would overlap our school-specific domain. MQTT can be introduced if hardware devices require it. BullMQ is an alternative if PostgreSQL jobs become a measured bottleneck; do not operate both job systems speculatively. Go is a later option for an isolated ingestion service if profiling justifies it, not a day-one rewrite.

## 4. Logical architecture

```mermaid
flowchart TD
  subgraph Clients
    P[Parent app]
    C[Crew app and offline queue]
    A[School admin web]
  end
  P --> E[TLS edge]
  C --> E
  A --> E
  E --> API[API and live gateway]
  Clients --> ID[OIDC identity service]
  API --> ID
  API --> DB[(PostgreSQL and PostGIS)]
  API --> V[(Valkey cache and fan-out)]
  DB --> W[Outbox and job workers]
  W --> DB
  W --> PUSH[FCM and APNs]
  W --> R[Routing and optimization]
  API --> O[Private object storage]
  W --> O
  DB --> B[Off-server backup storage]
```

All business writes go through the API. Native clients never connect to PostgreSQL, Valkey or the identity administration endpoint. Maps use separately served public map tiles, not public student/location data. Observability and management endpoints stay on the private network. OIDC is a trust boundary: identity authentication does not grant school access by itself.

Keep modules in one application codebase. Deploy API and worker entrypoints separately; they can share a host during the pilot. Routing preprocessing is an offline job, not an API startup operation.

## 5. Tenancy and identity

Hierarchy: platform → customer organisation → school → campus. Organisation is the contractual tenant; school and campus are additional access scopes. Support a one-school organisation without special cases. A global identity can hold memberships in several organisations; each request selects and verifies one scope.

Every tenant-owned row has `organisation_id`; school-owned rows also have `school_id`. Enforce matching parent/child scopes with composite foreign keys, not only application filters. PostgreSQL RLS is defence in depth: use a non-owner, non-superuser application role without BYPASSRLS, FORCE RLS where appropriate, and transaction-local verified scope. No session-wide tenant setting may leak through a connection pool. Tenant workers establish scope for every job. Migration credentials are separate. Keycloak uses a separate database/user from the application.

Use one product realm initially, with separate OIDC clients for admin, parents and crew. Domain permissions and guardian links live in the application DB, not huge token role lists. Mobile uses the system browser and PKCE; credentials/tokens use OS-protected storage. Web uses an API/BFF session with HttpOnly, Secure, SameSite cookies and CSRF checks for state-changing requests. Require MFA for administrators and platform operators. Revoke memberships promptly and revalidate open subscriptions; do not wait indefinitely for token expiry.

No SMS means a different enrolment workflow: school imports records, verifies guardians, and provides an expiring, single-use activation credential through an approved school channel. A phone number is a contact field, not proof of identity. Use a supported Keycloak provisioning/required-action workflow, and test activation in a spike. Account recovery uses a verified channel or an audited school-assisted process; no shared default passwords. Usability and staffing of this process must be agreed with a pilot school.

Guardian permissions are explicit per child and purpose. A parent can view the relevant bus during an authorised trip window, not its entire day or other children's names, homes or attendance. Route/stop details must be redacted to avoid exposing other households.

## 6. Data model and invariants

| Entities | Critical design |
|---|---|
| Organisation, School, Campus, Membership | Scoped roles, status and time of revocation |
| Student, GuardianLink, TransportEnrolment | Effective dates, authorised contact, AM/PM stop assignments |
| Vehicle, Staff, DeviceRegistration | Device belongs to an enrolled operator; credentials are revocable |
| Route, RouteVersion, Stop, Schedule | Published versions immutable; retain order and planned times |
| Trip, TripAssignment, TripStop, TripRoster | Snapshot the route and roster; preserve assignment changes with effective times |
| TrackingSession, GPSPoint, LatestPosition | One active tracking authority per trip; capture and receipt times differ |
| AttendanceEvent, AttendanceProjection | Append-only events plus current state; corrections reference original events |
| AbsenceNotice, StopChangeRequest | Approved changes are not automatic because a parent requested them |
| Incident, Complaint, Maintenance, Document | Ownership, status history, secure attachments and retention |
| OutboxEvent, Notification, DeliveryAttempt | Durable intent, deduplication and provider outcome |
| AuditEvent, ExportJob, ModuleEntitlement | Trace sensitive actions, bound downloads, enforce paid modules server-side |

Database invariants: no overlapping active assignment of the same bus or driver unless an explicit reviewed policy permits it; one active tracking session; unique event IDs within tenant/device context; no cross-tenant foreign key; no unreviewed over-capacity assignment. Use range/exclusion constraints or transaction locks for overlapping schedules. Unique trip generation key includes schedule, local service date and run identifier. Store UTC instants and school timezone separately.

Attendance state per trip leg: EXPECTED → BOARDED → ALIGHTED; EXPECTED may become ABSENT or NO_SHOW. A second boarding can only occur through a defined reboarding/transfer operation, not a duplicate tap. Resolve a late absence notice against an already-boarded child as a conflict. Counts are derived from accepted events. Alighting confirmation is not automatically evidence of authorised handover.

Trip states: PLANNED → ACTIVE → RECONCILING → COMPLETED. Cancellation is explicit; an active trip can be ABORTED with outstanding students assigned to an incident/transfer workflow. Completion requires reconciled onboard records and bus-check acknowledgement. An audited administrative override records reason and unresolved exceptions; it must not silently fabricate alighting events. GPS returning to school never completes a trip by itself.

## 7. Tracking and offline contracts

Start a trip while online after permissions, local storage, identity and assignment checks. Persist the server-issued tracking-session ID and roster locally. Allow the already-started trip to continue offline. Cold offline start is disabled initially; school uses the documented fallback. A later offline-start capability requires signed preauthorisation and duplicate-trip conflict rules.

Suggested ingestion contract:

```json
{
  "schemaVersion": 1,
  "trackingSessionId": "opaque-id",
  "batchId": "uuid",
  "points": [
    {"eventId":"uuid","sequence":42,"capturedAt":"2026-09-19T02:30:00Z",
     "latitude":28.61,"longitude":77.21,"accuracyMeters":12,
     "speedMps":8.5,"batteryPercent":74}
  ]
}
```

`POST /v1/trips/{id}/locations:batch`: authenticate enrolled device/user, verify current or historical session assignment, bound payload to 200 points/256 KiB, validate coordinates/times and rate limits. Acknowledge only after database commit. Return accepted, duplicate and rejected IDs with reason codes. Local SQLite removes acknowledged records only. Quarantine implausible points; do not interpolate them into apparent live movement. Bounded offline capacity: at least 24 tracking hours; never silently evict unacknowledged attendance records.

Use server-receipt time for online health and capture time for location age. Sequence numbers order a session; device replacement creates a new session epoch. Late historical points are stored without replacing a newer latest location or generating current approach alerts. Handle clock skew explicitly. A closed trip may accept authorised historical samples in a defined reconciliation window, never reopen automatically.

Online target: sample around every 10 seconds, with stationary battery-saving behaviour evaluated in field tests. HTTPS may batch several samples on reconnect. Driver sees last successful sync, queued count and GPS status. Stop tracking outside the authorised trip window. Force-stop, permission revocation, disabled GPS and a dead battery can stop tracking: show stale status, do not promise impossible background continuity. Android foreground services have specific permission/start restrictions [S1]; Expo also documents platform-specific background limits [S2].

Attendance uses a separate durable event queue with event ID, trip, student, action, timestamp, roster version and actor. On reconnect replay in order; server checks transitions under a lock/version check. Conflicts go to an exception inbox. Offline entries display as pending, not confirmed to parents until accepted.

WebSockets authenticate each connection and subscription. Authorise the exact trip, enforce school/guardian scope, disconnect revoked subscriptions and cap channels. A snapshot API repairs gaps after reconnect. Use Valkey pub/sub as best-effort fan-out; durable domain events remain in PostgreSQL. A missed live update must not mean lost attendance.

## 8. API and event consistency

Publish OpenAPI and generate typed clients. Representative endpoints: trips/today; trip start/complete; telemetry batch; attendance events; absence notices; approved assignment changes; route versions; issues; notification inbox; asynchronous exports.

Commands accept an idempotency key scoped to actor, tenant and operation. Persist request hash and response; reusing a key with different input is a conflict. Use a version/If-Match on mutable plans and assignments. Return structured errors: code, request ID, safe message, field errors and retryability. Paginate and cap all collection/export endpoints.

A transaction writes attendance/trip changes plus an outbox event. A dispatcher submits jobs using stable event IDs. If it crashes between submission and marking dispatch, replay remains safe. pg-boss provides PostgreSQL-backed job primitives [S3], but external side effects still require idempotency: no claim of exactly-once push delivery.

Notification uniqueness: event + recipient + channel + template version. Retry transient failures with bounded exponential backoff; record permanent failures, invalidate dead push tokens and expose a dead-letter/retry workflow. Push payload carries minimal identifiers, not sensitive child details. Parent opens the authenticated durable inbox. OS permission denial or provider acceptance never proves delivery/read.

Emergency events require a durable incident, acknowledgement owner, timeout and escalation procedure. With push-only delivery, an in-app call action/manual phone procedure is the fallback; no promise of guaranteed emergency dispatch when connectivity is absent.

## 9. Maps, ETA and optimization

MapLibre displays maps; it does not provide the tile dataset. Host regional tiles with attribution and a documented refresh pipeline. Respect map-data licences and provider policies; do not use public OSM tile servers as free production infrastructure [S4]. OSRM supplies routing capabilities [S5]. Use bounded school/region extracts and benchmark preprocessing RAM/disk separately from serving.

ETA v1: configured timetable when trip has not started; remaining route distance, observed progress, historical segment travel time and stop dwell times during a trip. Display a range and last-update time. Proposed stale threshold 60 seconds; suppress precise ETA after 120 seconds or poor GPS quality. Calibrate thresholds and ETA error on field traces. Never claim live traffic support without a source.

Approaching/deviation/idle/speed observations use quality filtering, multiple samples, hysteresis and per-trip cooldowns. Speed thresholds are configured operational limits, not inferred legal road limits. Arrival at a stop is not boarding. A route change resets relevant route-progression calculations with history preserved.

Optimization uses OR-Tools capacity/time-window constraints [S6], route-duration matrices from our routing engine, a strict solve timeout, and an asynchronous proposal. Admin reviews and publishes it as a new route version. Keep school ownership, student capacity, maximum ride time and permitted stops explicit. An infeasible result preserves the previous plan. Do not modify an active trip automatically.

## 10. Scale envelope and performance targets

Assumptions: 40 students/bus, 4 active hours/day, 22 service days/month, 10-second samples. The service must handle school-hour concurrency, not only daily averages.

| Schools | Buses/school | Buses | GPS writes/s at full activity | GPS points/month |
|---:|---:|---:|---:|---:|
|10|10|100|10|3,168,000|
|10|30|300|30|9,504,000|
|10|50|500|50|15,840,000|
|50|10|500|50|15,840,000|
|50|30|1,500|150|47,520,000|
|50|50|2,500|250|79,200,000|
|100|10|1,000|100|31,680,000|
|100|30|3,000|300|95,040,000|
|100|50|5,000|500|158,400,000|

At 5,000 buses, assume 200,000 enrolled students and initially test 50,000 concurrent parent viewers (25%). A 10-second view update means about 5,000 outbound updates/s; fan-out, authentication and reconnect storms need independent tests. This is a workload hypothesis, not measured usage.

At an assumed 300–600 bytes per stored GPS point including indexes, 158.4m points use roughly 48–95 GB for one month before WAL, replicas, backups, bloat or other tables. Measure actual row/index sizes. Daily partition telemetry by receipt date; indexes match trip/time retrieval. Deduplicate through a session/event ledger with retention covering retries; a partitioned unique key cannot simply omit its partition key [S7]. Bound raw retention to 30 days and purge by partitions; longer-term reports use aggregates. Keep the append-only audit/attendance retention independent of raw GPS.

Proposed acceptance targets, not customer SLAs: normal command p95 ≤500 ms under declared load; p95 accepted online GPS visible within 5 seconds of server receipt; stale UI detected within 60 seconds of last valid online observation; notification job p95 enqueued within 5 seconds of commit (not phone delivery); no loss of committed attendance in process-crash tests. Test a 2× ingestion burst, 20% simultaneous reconnect, queue backlog, and a 4-hour steady peak. Track p99, pool wait, WAL, disk and memory as well as averages.

Initial service target: 99.9% API availability measured separately for transport windows and all hours. Backup recovery design target RPO ≤5 minutes and RTO ≤60 minutes, accepted only after measured restore tests. Async replication can lose the most recent commits in a catastrophic primary failure; choose synchronous replication only after measuring its latency/availability trade-off. A single-server pilot cannot claim high availability.

## 11. Deployment and operations

Pilot: one application host for API/workers/identity and an appropriately sized PostgreSQL deployment; routing isolated when memory/CPU tests require it. Keep databases private, expose only TLS edge, and store backups outside the failure domain. Colocation saves money but increases blast radius. Published earlier cost tables are planning envelopes, not a validated bill of materials for this design; identity, map preprocessing, retention and redundancy must now be priced explicitly.

Expansion: two API instances, independent worker capacity, PostgreSQL primary + standby on separate hosts, connection pooling, Valkey for shared fan-out, private routing endpoint and versioned object storage. Use controlled failover with fencing to avoid two writable primaries; no improvised automatic promotion script. Backups remain necessary with a standby. Benchmark dedicated CPU before promising large-fleet capacity on shared CPU.

Monitor GPS freshness by active bus, permission/device failures, ingestion rejection, queue/outbox age, push failures, attendance conflicts, database locks, pool wait, disk/WAL usage and backup age. Page a named founder during transport windows for broad tracking failures, critical queue delays or database issues. Never label GPS offline as a confirmed bus emergency.

Runbooks must cover: stale device, lost phone/revoke credentials, bus replacement, offline attendance reconciliation, database restore, deployment rollback, notification outage, disk exhaustion and suspected cross-tenant exposure. Each has detection, immediate action, owner, verification and communication steps. Drill a restore into an isolated environment before the first paid rollout and periodically thereafter.

Deploy immutable images with health/readiness checks and graceful connection draining. Use expand/backfill/contract migrations compatible with the current and previous app versions. Run migrations once as a controlled job. Keep mobile API compatibility for supported installed versions. Do not automatically run destructive down migrations on rollback. Separate staging secrets and use synthetic student data.

## 12. Security and data handling

Threat model assets: student identity, guardian relationships, live/historical locations, attendance, credentials, documents and administrative control. Trust boundaries: public phones/web, school administration, API, identity server, internal database, object storage, push providers and platform operators.

| Threat | Required controls and test |
|---|---|
| Wrong-school/child access | Scope checks, RLS, negative API/WebSocket/export/file tests with two tenants |
| Device impersonation or replay | Enrolment, revoked credentials, session epoch, event deduplication; replay old/new sessions |
| Forged GPS | Quality/anomaly flags and audit; recognise a compromised phone cannot be made fully trustworthy |
| Unsafe attendance change | Command authorisation, state machine, correction event and reason; race and replay tests |
| Shared invitation/QR | Single-use activation; QR identifies a roster entry but is not proof of custody or presence |
| Account takeover | Admin MFA, scoped sessions, brute-force limits, secure recovery and revocation |
| Malicious upload/export | Type/size validation, quarantine and scanning before download, signed scoped URLs, CSV formula neutralisation |
| Data exhaustion | Per-device/tenant quotas, capped batch sizes, export limits and backpressure |
| Support misuse | Time-limited reasoned access, audit and restricted exports; no permanent impersonation grant |

No secrets, tokens, precise locations or full child records in logs/traces. Encrypt transport and backups; restrict key access. Propose raw GPS 30 days, operational logs 14 days, and a configurable attendance/audit retention policy to be agreed with schools before launch. Retention periods are product proposals, not legal conclusions. Document who can request correction/deletion, where backups expire, and how deletion is re-applied after restoring an old backup. School agreements, privacy notices and applicable child-data obligations require review before live enrolment.

## 13. Testing and release gates

| Layer | Required tests | Runs |
|---|---|---|
| Domain | Trip/attendance transitions, capacity, dates/timezones, permission decisions, ETA staleness, retries | Every PR |
| Property/concurrency | Duplicate/reordered events, competing start/end, absence vs boarding, substitution vs upload, count invariants | Every PR for changed domains |
| DB integration | Real PostgreSQL/PostGIS: RLS with actual app role, constraints, transaction rollback, outbox, partitions | Every PR |
| Identity integration | Real test Keycloak: PKCE, session expiry, role revocation, guardian enrolment/recovery | Auth changes and release |
| Contract | OpenAPI client compatibility, error schemas, previous mobile-version requests | Every PR |
| Web E2E | Import → publish route → assign → trip → attendance → exception → report | Every PR smoke; full release |
| Mobile E2E | Permission handling, start, queue, reconnect, logout, revoked device, push deep links | Release and relevant changes |
| Real-device field | Screen locked, battery saver, incoming call, network loss, reboot, force-stop, app upgrade, low storage | Before device support and each tracking change |
| Performance | Intended fleet/viewers, reconnect burst, ingestion backlog, report/solver contention | Before expansion and major backend changes |
| Recovery | Kill worker after send, restart API mid-request, cache loss, DB outage, restore and migration rollback | Staging release drills |
| Security | Tenant/guardian matrix, upload abuse, dependency/container scans, secrets, authenticated DAST | PR scans; release security review |

Do not chase a blanket coverage percentage. Require branch/transition coverage for critical domain invariants and meaningful failure assertions. An API-success assertion alone does not test tenant isolation or durability. Do not mock PostgreSQL in RLS/transaction tests. Keep deterministic route traces and a controllable test clock.

Minimum named acceptance tests:
1. School A cannot fetch, subscribe to, export or download School B data.
2. A guardian cannot learn another child's attendance or retain tracking after access revocation.
3. Replaying one boarding command 100 times produces one accepted event and one logical notification.
4. Concurrent completion cannot silently drop a student still recorded onboard.
5. Late GPS cannot move the live marker backwards or trigger an approach push.
6. Thirty offline minutes survive app process restart and reconcile without duplicate records.
7. Substituting a bus/device invalidates live authority of the previous device while permitting authorised historical reconciliation.
8. Killing an outbox dispatcher at each crash boundary preserves committed business events.
9. Push outage preserves the inbox and records failed delivery; it does not report success to operations.
10. A backup restores into a clean environment within the measured recovery objective.

CI order: formatting/lint/typecheck → domain tests → real-service integration → contract/build → E2E smoke → dependency/secret/container scan → image/SBOM publish → staging deploy → migration smoke. Production promotion requires passing relevant load/recovery gates and a human release decision. Track exceptions with owner and expiry; never suppress a failing critical test to meet a date.

Definition of done for a feature: documented behaviour and permission scope; schema/migration; API contract; offline/failure handling where relevant; tests; observability; accessibility and actor UX check; rollback considerations; updated ADR/runbook when behaviour changes.

## 14. Repository and documentation layout

| Path | Purpose |
|---|---|
| apps/admin | Web dashboard |
| apps/parent, apps/crew | Separate native application entrypoints |
| apps/api, apps/worker | Backend HTTP/live and background entrypoints |
| packages/domain | Pure state machines and invariants |
| packages/contracts | Versioned API/event schemas and generated clients |
| packages/database | SQL migrations, repository interfaces, tenant context |
| services/optimizer | Python routing-optimization worker |
| infra | Compose, Ansible, proxy, monitoring and backup configuration |
| tests/fixtures, tests/load | Synthetic schools, GPS traces, load models |
| docs/requirements.md | Actor workflows, scope and acceptance criteria |
| docs/architecture.md | Context, containers, deployment and data flows |
| docs/data-model.md | Entities, constraints, retention and migration rules |
| docs/threat-model.md | Assets, boundaries, threats, mitigations and residual risks |
| docs/testing.md, docs/runbooks | Test matrix and operational procedures |
| docs/adr | Numbered architecture decisions with evidence and consequences |

First ADRs: modular monolith; tenant hierarchy/RLS; mobile tracking engine; identity without SMS; PostgreSQL jobs/outbox; HTTPS ingestion; map/routing source; telemetry retention; availability/backup topology; feature entitlements. Every ADR records context, choice, rejected alternatives, consequences and a revisit trigger. Export the diagrams into tldraw if desired, but keep text and diagram source versioned alongside the repository.

## 15. Execution order and gates

| Stage | Deliverable | Gate before proceeding |
|---|---|---|
| 0: observe and decide | One school-day walkthrough, actor responsibilities, guardian enrolment, handover and exception policies | A school operator can explain the proposed workflow and fallback |
| 1: tracking + auth spikes | Crew tracking on actual phones; offline queue; Keycloak invitation/recovery; MapLibre build | Real route evidence and acceptable onboarding; resolve native-module gaps |
| 2: engineering foundation | Monorepo, contracts, CI, real-service tests, scoped schema, identity and staging | Two-tenant negative tests and backup restore pass |
| 3: one complete trip | Import → route → assignment → trip → tracking → attendance → parent inbox → close | Online/offline journey and audited correction pass |
| 4: operational core | Substitutions, stale GPS, emergencies, incidents, reconciliation, exports | Failure drills and agreed supported-device matrix pass |
| 5: supervised rollout | 1–3 schools, daily telemetry/UX review | Proposed 10 school days without unresolved critical safety/privacy/data-loss defect |
| 6: complete modules | Fleet care, advanced reports, optimization, module packaging | Each module meets definition of done; no regression of trip loop |
| 7: expansion | 10 → 50 → 100 schools in batches | Load/restore targets met for next fleet size, measured spend and support owner available |

No reliable schedule can be committed without auditing existing code and confirming engineering availability. Keep the feature roadmap; use gates to decide readiness rather than equating generated code with a launchable service.

## 16. Open decisions with defaults

- Crew phones: Android-first proposed. Record models/OS versions, battery habits and ownership before implementation.
- Attendant coverage and handover policy: confirm who marks attendance and what school considers a completed drop.
- Geography: assume bounded operating regions, not a whole-world tile/routing deployment.
- Parent activation/recovery: school-mediated process proposed; validate it with users and the identity spike.
- Hosting region/data residency: choose before provisioning, based on contracts and applicable obligations; no jurisdiction assumed here.
- Morning/afternoon variability: separate schedules and student stop assignments by default.
- Availability: define what outage a school can tolerate and fund the corresponding topology.
- Retention and privacy: agree retention classes and responsible roles before real student data is loaded.
- Codebase: inspect it before scaffolding to reuse working functionality and avoid duplicate auth/data models.

## 17. Source notes

These sources ground platform capabilities; architecture choices and capacity estimates above are engineering proposals. Documentation consulted 19 September 2026.

- [S1 Android foreground service types](https://developer.android.com/develop/background-work/services/fgs/service-types)
- [S2 Expo Location](https://docs.expo.dev/versions/latest/sdk/location/)
- [S3 pg-boss project](https://github.com/timgit/pg-boss)
- [S4 OpenStreetMap tile usage policy](https://operations.osmfoundation.org/policies/tiles/)
- [S5 OSRM project](https://project-osrm.org/)
- [S6 OR-Tools vehicle routing](https://developers.google.com/optimization/routing)
- [S7 PostgreSQL table partitioning](https://www.postgresql.org/docs/current/ddl-partitioning.html)
- [PostgreSQL row security](https://www.postgresql.org/docs/current/ddl-rowsecurity.html)
- [Keycloak OIDC](https://www.keycloak.org/securing-apps/oidc-layers)
- [Keycloak container deployment](https://www.keycloak.org/server/containers)
- [MapLibre React Native](https://maplibre.org/maplibre-react-native/)
- [pgBackRest](https://pgbackrest.org/)
- [Traccar API reference](https://www.traccar.org/api-reference/)

Source feature scope: user-provided Pasted markdown(20260916-061830).md, reconciled with subsequent phone-only, push-only and FOSS-first requirements.
