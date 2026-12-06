# First implementation seam · dated trip

**Product contract and implementation status.** The full journey includes mobile and subscription work beyond the HTTP slice below. Publish → start → observe → disconnect → recover → end. This integrates the panels and supplies the source facts for the five modules.

- **Plan.** A dispatcher publishes one dated run with immutable plan revision, ordered stops, expected roster, and assigned crew/vehicle. Plan revision and trip identity travel with crew actions.
- **Authority.** The assigned crew changes trip state. Guard access is based on a school-approved guardian link and trip roster. The backend resolves tenant and actor from authenticated context and checks assignments on every write and read. Start with two synthetic schools and a cross-school denied case.
- **Transitions.** Scheduled → active → completed. A start accepted by the service grants a trip capture session. User sees pending and confirmed states distinctly. On local end, capture stops immediately; completion stays pending until Crew uploads and receives acknowledgement for every queued fix, then submits the final sequence. Start retries return the same session while active and are rejected after completion. An identical end retry returns the same completion result. Substitutions and canceled runs need explicit later transitions.
- **Location.** Persist samples on device with stable event ID, capture session, sequence, capture time and accuracy. Server validates the session, commits before acknowledging, and handles duplicates. Older replay may enrich history while the viewer retains the newest valid position. Expired or revoked authority gets an explicit response. The client retains pending events until a terminal outcome.
- **Viewer.** Either fresh, stale with timestamp, unavailable, or completed. Distinguish a permission/capture failure from missing network when known. GPS coordinates cannot mark attendance.
- **Consumers.** Attendance, notifications, reports and safety consume committed events or explicitly authorized commands. Feedback links to school and optionally a trip without becoming part of trip state.

## End-to-end acceptance across increments

The current PR verifies the HTTP and database portions. Hosted transport, live subscriptions and phone-side shutdown have separate gates. Use the [synthetic two-school fixture](../tests/fixtures/two-school-onboarding.json). The first PR should establish the runnable test entry point and a narrow school-to-trip path. Use fixture-backed identities for the synthetic integration suite until the identity provider is selected. Real distribution and production sign-in are subsequent checks.

| Case | Expected result |
|---|---|
| School A publishes a run and assigned crew starts it | Only the assigned crew can change state. Both approved guardians see the right child's active trip. |
| School B uses the same roster number | Its guardian cannot read or subscribe to school A's trip. Tenant-specific records remain distinct. |
| School A revokes a guardian link | Subsequent reads and location updates stop for that guardian. The other approved guardian still sees the trip. |
| Crew loses network and retries after a committed response is lost | The same sample creates one durable effect. Historical replay preserves the newest location. |
| Crew requests end during an outage | Capture stops locally and completion is visibly pending until accepted by the server. |

## HTTP contract · v1 trip slice

The [request handler](../apps/api/src/trips/http.ts) accepts Fetch API Request/Response objects. The host supplies authenticated actor and current school membership. The test-suite identity header is confined to the integration test. This slice can be wired into a network server once authentication and hosting are chosen.

| Method and path | JSON fields | Success |
|---|---|---|
| POST /v1/trips | tripId (stable client UUID), serviceDate (YYYY-MM-DD), crewId, studentIds | 201 for publication or 200 for an identical retry, with tripId and status |
| GET /v1/trips?serviceDate=YYYY-MM-DD | None | 200 with one row per trip visible to the actor's role: a dispatcher sees the school's trips, a crew member its assigned trips, a guardian trips carrying a linked student; each row carries studentIds (the actor's linked students on that trip; empty for dispatcher and crew) |
| GET /v1/students | None | 200 with the signed-in guardian's linked students (studentId, rosterNumber) for child selection; guardian only |
| POST /v1/trips/{tripId}/start | None | 200 with active status and captureSession |
| POST /v1/trips/{tripId}/fixes | captureSession, sequence, latitude, longitude, capturedAt (epoch ms) | 200 with outcome recorded or duplicate |
| GET /v1/trips/{tripId}/students/{studentId} | None | 200 with status, freshness (fresh/stale/unavailable/completed) and latest fix (with server age) or null |
| POST /v1/trips/{tripId}/end | captureSession, finalSequence | 200 with completed status |

A duplicate publication with conflicting content or a reused location sequence with a different payload returns 409. Start retries return the existing capture session while the trip is active. The store locks the trip row for capture mutations and acknowledges only after commit. Crew numbers fixes consecutively from 1 and persists the final sequence with the pending end command. A final sequence of 0 means no fixes. A premature end returns 409 and leaves the trip active while Crew drains and retries. A revoked crew membership stays in history and loses access to new requests. The latest view uses the indexed maximum sequence within the trip. The guardian query checks the current link on each snapshot. Freshness is derived server-side from each fix's receive time, not the device clock: an active trip is fresh within 30 seconds (about three missed 10-second samples) of the last received fix, stale beyond it, and unavailable when active with no fix yet; a completed trip reads completed. The latest fix carries receiveAgeMs, the time since the server last heard from the bus; a map showing how old the dot is should use the client's own capturedAt delta, not this health signal. Distinguishing a capture/permission stop from a network gap needs a phone-side heartbeat and is a later increment. Live subscriptions, phone-side persistence, route stops and production sign-in are separate increments.

Run unit tests with `npm test` and static checks with `npm run typecheck`. Run the [HTTP/database integration suite](../tests/integration/trip-http.test.mjs) with `TRAQBUS_TEST_DATABASE_URL` set to a disposable PostgreSQL database and `npm run test:integration`. The setup account needs to create schemas and temporary roles. Application database queries run under a restricted role in the test.

The development transport branch includes a [Node HTTP bridge](../apps/api/src/http-server.ts). The integration harness binds the server to loopback and supplies synthetic identity inside the test. The pending production host must wire verified identity before exposing these routes.

## Synthetic staging setup

Apply the migrations to a dedicated synthetic staging database. Set `TRAQBUS_STAGING_SEED_DATABASE_URL` to that database's seeding connection and run `npm run seed:staging`. The same fixture sets up the integration suite. It creates two schools, overlapping roster numbers, dispatcher and crew memberships, and guardian links. Repeated runs preserve existing rows and restore missing fixture rows. Keep this data separate from any school pilot because rerunning the seed restores fixture links removed during revocation testing.

Fixture auth uses the aliases for local development. For hosted Clerk sign-in, create synthetic Clerk accounts first and set `TRAQBUS_STAGING_CLERK_SUBJECTS` to a JSON object mapping fixture aliases such as `dispatcher-a`, `crew-a` and `guardian-a1` to their Clerk user IDs. The seed uses those IDs for memberships and guardian links, including the same account's links across schools. Use the same mapping on later runs. Publish a dated trip via the API with the seeded crew ID.

## Hosted dated-trip smoke

After deploying and seeding the dedicated staging database, run `npm run smoke:staging`. Set `TRAQBUS_STAGING_ORIGIN` to the trusted HTTPS staging origin and reuse `TRAQBUS_STAGING_CLERK_SUBJECTS` from seeding. Mint all four short-lived Clerk session tokens immediately before running. Provide them in `TRAQBUS_STAGING_DISPATCHER_TOKEN`, `TRAQBUS_STAGING_CREW_TOKEN`, `TRAQBUS_STAGING_GUARDIAN_A_TOKEN` and `TRAQBUS_STAGING_GUARDIAN_B_TOKEN` for dispatcher-a, crew-a, guardian-a1 and guardian-b. The script creates a new synthetic trip and checks publishing, school isolation, start retries, GPS replay, incomplete closure, and location removal on completion. The completed trip stays in staging for diagnosis.
