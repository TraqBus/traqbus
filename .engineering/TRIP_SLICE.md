# First implementation seam · dated trip

**Proposed contract for stack approval.** Publish → start → observe → disconnect → recover → end. This integrates the panels and supplies the source facts for the five modules.

- **Plan.** A dispatcher publishes one dated run with immutable plan revision, ordered stops, expected roster, and assigned crew/vehicle. Plan revision and trip identity travel with crew actions.
- **Authority.** The assigned crew changes trip state. Guard access is based on a school-approved guardian link and trip roster. The backend resolves tenant and actor from authenticated context and checks assignments on every write and read. Start with two synthetic schools and a cross-school denied case.
- **Transitions.** Scheduled → active → completed. A start accepted by the service grants a trip capture session. User sees pending and confirmed states distinctly. On local end, capture stops immediately; pending end syncs when connectivity returns. A duplicate start/end resolves to the same result. Substitutions and canceled runs need explicit later transitions.
- **Location.** Persist samples on device with stable event ID, capture session, sequence, capture time and accuracy. Server validates the session, commits before acknowledging, and handles duplicates. Older replay may enrich history while the viewer retains the newest valid position. Expired or revoked authority gets an explicit response. The client retains pending events until a terminal outcome.
- **Viewer.** Either fresh, stale with timestamp, unavailable, or completed. Distinguish a permission/capture failure from missing network when known. GPS coordinates cannot mark attendance.
- **Consumers.** Attendance, notifications, reports and safety consume committed events or explicitly authorized commands. Feedback links to school and optionally a trip without becoming part of trip state.

## First PR acceptance

Use the [synthetic two-school fixture](../tests/fixtures/two-school-onboarding.json). The first PR should establish the runnable test entry point and a narrow school-to-trip path. Use fixture-backed identities for the synthetic integration suite until the identity provider is selected. Real distribution and production sign-in are subsequent checks.

| Case | Expected result |
|---|---|
| School A publishes a run and assigned crew starts it | Only the assigned crew can change state. Both approved guardians see the right child's active trip. |
| School B uses the same roster number | Its guardian cannot read or subscribe to school A's trip. Tenant-specific records remain distinct. |
| School A revokes a guardian link | Subsequent reads and location updates stop for that guardian. The other approved guardian still sees the trip. |
| Crew loses network and retries after a committed response is lost | The same sample creates one durable effect. Historical replay preserves the newest location. |
| Crew requests end during an outage | Capture stops locally and completion is visibly pending until accepted by the server. |
