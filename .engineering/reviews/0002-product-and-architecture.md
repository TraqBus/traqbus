# Traqbus · from route plan to reliable school operation

**Status** Long-term engineering proposal. The [commercial v1 brief](../releases/sellable-pilot.md) owns the current release scope and deadline. The workspace starts with an [18-sheet atlas](../../base_docs/Traqbus_Architecture_Pack/Traqbus_Visual_Atlas.html), a [feature inventory](../../base_docs/Traqbus_Architecture_Pack/Feature_Coverage.csv) and a [candidate blueprint](../../base_docs/School_Bus_Architecture_Blueprint.md). There is no product code or verified deployment. Treat the feature inventory as a discovery backlog, and use the milestone table below to decide when to implement each capability.

## What we are building

A school transport operations product. A dispatcher publishes who and what should run today. Crew record what happened in the field. A guardian can answer three immediate questions for a linked child: is their trip running, when should I be at the stop, and what has the school actually confirmed? The school can resolve exceptions and explain them later.

The three interfaces have different jobs:

| Surface | Daily job | Critical failure |
|---|---|---|
| Dispatcher web | Prepare school/campus, routes, stops, staff, vehicle and roster. See trips, freshness and exceptions. | An assignment change reaches only some actors, or a stale bus appears current. |
| Crew mobile | Open today's assignment, start/end, capture location during the trip, work through the stop roster, signal a delay or incident. | Weak connectivity makes actions disappear or the phone keeps tracking after the trip. |
| Guardian mobile experience | Pick a linked child, see today's stop, trip, freshness and eventually ETA and confirmed attendance. Receive relevant notices and raise issues. | A guardian sees another family’s data or mistakes a GPS position for a child handover. |

### The lifecycle and its records

1. **Set up the school.** Establish a tenant, authorized staff, the school/campus boundary, guardians and their child links. Configure calendar, routes, stops and vehicles.
2. **Publish dated trips.** A route is a reusable template. A trip is a dated run with a versioned plan, assigned vehicle and crew, and an expected roster. Morning pickup and afternoon drop may use different stop assignments.
3. **Execute.** Crew start the assigned trip, the phone captures location while tracking is allowed, and the backend shows the freshest authorized location with its age. Actual assignments and later substitutions remain traceable.
4. **Handle exceptions.** Connectivity, GPS permission, route detours and assignment changes have distinct meanings. The phone queues allowed work during an outage; the viewer gets the last known position and its timestamp. The backend accepts authorized retries idempotently and moves the live view forward only with newer valid samples. A changed assignment may require dispatcher resolution for late events.
5. **Close and learn.** Close the trip, stop tracking, reconcile open roster exceptions when attendance is enabled, and make the trip record available to authorized users. Notifications, complaints and reports use committed facts and preserve who acted.

Three concepts are worth getting right early. A **plan** says what should happen. A **location sample** describes a bus at a time with estimated accuracy. An **attendance event** records an authorized human action. Keep distinct ownership and timestamps for all three. See atlas sheets 03, 06, 07, 08 and 13.

## Milestones and why they are ordered this way

| Milestone | What ships or gets decided | Why now and exit evidence |
|---|---|---|
| **0 · Define the pilot** | Observe one school’s dispatch and handover. Confirm crew device/OS mix, required guardian channels, roles, connectivity expectations, and what a missed pickup means. Map the existing atlas to actual school practice. | Device availability and real workflows can change the stack and scope before any scaffolding. Exit with one agreed journey, failure cases and a stack decision brief. |
| **1 · One reliable trip** | Minimal dispatcher setup of one dated trip and linked guardian, assigned crew start/end, trip-scoped phone GPS, authorized viewer with freshness, and durable retry for the first supported write paths. Seed synthetic data and use two test tenants. Use a basic route/stop view and timestamp. | One trip exercises identity, assignment, capture, transport and authorized presentation. A convincing map demo alone tests only the last link. Exit with denied cross-school access, no backwards marker on replay, clear stale state, auditable trip state and tracking stopped at closure. |
| **2 · Run a school day** | Admin route/stop CRUD and calendar, school rollovers and basic roster management, substitutions, multiple linked children, crew pickup/drop checklist, parent absence and dispatch corrections, push for start/delay/pickup/drop where configured. Define ETA uncertainty before showing ETA. | Give staff enough workflow to run a real day and reconcile mistakes. Exit with a dispatcher able to handle a late bus, wrong assignment, missed stop and attendance correction using agreed rules. Approve privacy, data retention, recovery and school operating procedures before live data. |
| **3 · Operate the pilot** | Fleet view, vehicle issue and incident workflows, escalation and acknowledgement, preferences/broadcasts, complaints, trip and attendance reports, observability, backup restore and support. Move any safety workflow the school requires into the pilot gate. | Exceptions and support determine whether a school can rely on the product. Exit with a staff walkthrough, restore evidence, and load results for bell-time concurrency, reconnect traffic and viewer fan-out. |
| **4 · Expand on usage** | CSV imports/exports at volume, multi-campus admin, documents, maintenance, analytics, route optimization, integrations, white-label and tier/add-on enforcement. Revisit QR, RFID/NFC, biometrics and alternate messaging as explicit product decisions. | These multiply policy, support and implementation paths. Agree on entitlement rules and adopt one capability at a time when there is demand and a measurement for success. |

### What I would build first

The first slice is **publish → start → watch → disconnect → recover → end**. Use two synthetic schools, an assigned test phone and a linked guardian. Start with a dated trip contract and a minimal operational screen per actor. Have the viewer read an authorized snapshot. Add live transport only when the required freshness or traffic makes it worthwhile. This lets us exercise the full loop without investing in a full editor, an ETA engine or a map provider migration.

The first design artifact is the trip contract: actors and allowed transitions, IDs and event outcomes, what the crew phone keeps locally, and how the viewer distinguishes fresh, stale and completed. Annotate atlas sheets 06–07 when those choices change. Put rationale in the ADR, wire behavior in one API contract, and operational verification in one test record.

## Mobile evidence and how to apply it

| Reference | What it establishes | What follows for Traqbus |
|---|---|---|
| Flexport’s published Transmission app | React Native and Expo shipped a cross-platform driver-facing logistics app. The article documents in-app GPS and lists background GPS as a later need. [Firsthand account](https://blog.expo.dev/react-native-and-expo-at-flexport-2ac7841b2268) | Credible for UI and logistics workflows. Continuous locked-screen capture remains a separate lifecycle decision. |
| Uber Driver’s published architecture | Uber describes native driver-app architecture, scoped workers and isolated map layers. Historical engineering evidence. [Driver RIBs](https://www.uber.com/us/en/blog/driver-app-ribs-architecture/) · [Map layers](https://www.uber.com/pt/en/blog/building-a-scalable-and-reliable-map-interface-for-drivers/) | Tie capture to an explicit trip lifecycle and keep independently changing map features separate. |
| Traccar and OwnTracks | Traccar publishes a Kotlin Multiplatform background location SDK with React Native and Flutter wrappers. OwnTracks publishes Android and iOS apps using platform location capabilities. [Traccar](https://github.com/traccar/traccar-client-sdk) · [OwnTracks](https://github.com/owntracks) | Inspect existing capture, persistence and protocol code first. A native capture layer and shared UI are compatible choices. Verify protocol fit, lifecycle semantics, licence and maintenance before adoption. |
| Expo and the OS vendors | Expo documents background location and warns that user termination stops it, with behavior differing by platform and event. Android restricts starting a location foreground service from the background. Apple documents background Core Location requirements. [Expo](https://docs.expo.dev/versions/latest/sdk/location/) · [Android](https://developer.android.com/develop/background-work/services/fgs/restrictions-bg-start) · [Apple](https://developer.apple.com/documentation/corelocation/handling-location-updates-in-the-background) | Start tracking while the crew app is visible. Define what happens on screen lock, system process termination, user force-stop and restart individually. Design a visible degraded state and explicit recovery where necessary. |
| Shopify’s change of direction | In 2025 Shopify reported strong React Native performance at scale. In 2026 it announced a return to Swift/Kotlin, citing the economics of coding agents for its teams. [2025 experience](https://shopify.engineering/five-years-of-react-native-at-shopify) · [2026 decision](https://shopify.engineering/back-to-native) | AI-assisted development makes a smaller native codebase more viable. Platform-specific release, permissions, debugging and real-device verification remain ownership costs. Neither article measures a driver tracking workload. |

The practical split is **capture, maps, and app UI**. A React Native map can wrap a native renderer, as MapLibre does, while capture uses an independently selected SDK or service. Parent and crew also have different permission needs. If dispatch can supply or standardize on Android, Kotlin is my starting crew choice. If the pilot requires both platforms immediately, shortlist React Native with a native capture core and compare it against two native clients on team ownership and the required OS behavior. A viewer can start on authenticated mobile web if store distribution and push are outside the first slice. [MapLibre architecture](https://maplibre.org/maplibre-react-native/docs/setup/getting-started/)

Published evidence can answer API behavior and eliminate candidates. A local integration check earns its place when it measures our devices, trips, policy or composition. For example, verify queue recovery with Traqbus’s authorization contract and measure battery impact on the actual pilot handset. There is little value in building three complete apps to compare documented APIs.

For AI, start with the engineering workflow. Give agents small interfaces, stable contracts, explicit state transitions, real fixtures and a narrow index of sources. Runtime ETA can start from planned routes and observed progress once there is enough reliable data. Assess future models against a measured baseline and keep attendance and permission decisions deterministic.

## Choices that affect the implementation order

| Decide | Why it matters | Starting position |
|---|---|---|
| Crew devices and guardian entry point | Determines whether we own Android only, two app stores, or a phone app plus web. | Inventory actual devices first. Split viewer UI from capture. |
| Guardian linking, tenant boundaries and revocation | Every live view, subscription, job and export depends on this. Migration later risks exposing data. | School-mediated links and server-side relationship checks. Evaluate PostgreSQL row policies as defense in depth. When revoking, cover live viewers as well as API requests. |
| Offline authority and acknowledgement | A retry may arrive twice, after process death, or after crew reassignment. | Durable commit before acknowledgement, stable IDs, explicit stale/invalid outcomes, and separate historical and current views. |
| Maps and geospatial pipeline | Capture, tiles, route geometry, map matching and ETA have independent cost and correctness. | Display planned geometry and last valid fix first. Compare map coverage and provider terms for the pilot area. Add PostGIS when actual spatial queries justify it, and ETA once progress and ETA error can be measured. |
| Backend and hosting | Operational burden and team fluency matter more than a framework brand at pilot scale. | Modular API and PostgreSQL. Introduce durable async work for notifications and exports. Scale ingest, worker and viewer fan-out where measurements locate pressure. |
| Retention and entitlements | Student/location access policies and commercial limits travel through every feature. | Keep authorization, entitlement and retention distinct. Confirm who sees history, for how long, and what tier rules apply before enforcing them. |

Model throughput with active buses divided by sample interval, then model viewers, notification bursts, reconnect batch sizes and report workloads separately. For illustration, 500 buses at one fix per 10 seconds yield 50 fixes/second before bursts and independent viewer traffic. This is arithmetic, not a capacity claim. Capture queue depth, ingest latency, viewer freshness, location gap distribution and battery during the selected integration. [PostgreSQL row security](https://www.postgresql.org/docs/current/ddl-rowsecurity.html) · [Safe retries](https://aws.amazon.com/builders-library/making-retries-safe-with-idempotent-APIs/) · [Google SRE Workbook](https://sre.google/workbook/table-of-contents/)

## Reading together

1. Read [Building Mobile Apps at Scale](https://www.mobileatscale.com/), chapters 7 and 28. Ask which code Traqbus can share and which behaviors the operating systems own.
2. Read [Uber’s map-layer case](https://www.uber.com/pt/en/blog/building-a-scalable-and-reliable-map-interface-for-drivers/) and inspect [Traccar’s core and wrappers](https://github.com/traccar/traccar-client-sdk). Sketch the boundary between capturing a fix and displaying it.
3. Read [Making retries safe with idempotent APIs](https://aws.amazon.com/builders-library/making-retries-safe-with-idempotent-APIs/) alongside atlas sheet 07. Walk through a committed event whose response never reaches the phone.
4. Read [C4](https://c4model.com/) and [Diátaxis](https://diataxis.fr/). Use C4 to choose a diagram's level, and Diátaxis to decide which reader question the accompanying doc answers.

The [resource index](../RESOURCES.md) has deeper entry points by role. The [ADR](../decisions/0001-stack-evaluation.md) is the place to record approved choices after the pilot constraints are established.
