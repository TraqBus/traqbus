# 0011: Panic button response

Status: approved 2026-12-12 by the Head of Engineering, with one change to point 2 (see Approval).

## Context

AIS-140 units have a panic button. The state backend receives the alert as the primary
server. Traqbus receives it on the secondary server. Today the gateway stores every panic
packet in `device_events`, once per unit and GPS time, and logs a live one at warn level. Nobody
is notified yet, and a log line is not a response. The state's control room response varies,
and we cannot assume it reaches the school. Panic buttons are also pressed by accident, often by
children.

## Decision needed

1. **Who is alerted.** Proposal: the school's dispatchers (admin app push plus an SMS fallback)
   and that trip's crew. Parents are not alerted by default: a false alarm reaching 40 parents
   is its own incident.
2. **Acknowledgement.** Proposal: a dispatcher must acknowledge within 2 minutes. If nobody does,
   it escalates to a second contact per school, the transport in-charge. Every step is recorded
   (#97 timeline).
3. **Resolution.** Proposal: acknowledged, then resolved as genuine, accidental or test, with a
   note. Parents are told only by a dispatcher's explicit action.
4. **Buffered panics** (a unit that was offline when pressed) are recorded and shown, but not
   escalated as live.
5. **Repeated presses.** Presses from one unit within 10 minutes join the open incident instead of
   opening new ones, so a stuck or repeatedly pressed button does not flood dispatchers.
6. **Coverage hours.** Each school names who is on call for trip hours (often 6:30 to 9:00 and
   13:00 to 16:00). If push and SMS both fail (provider down), the incident shows as unacknowledged
   in the admin app and our own on-call is alerted.
7. **Not an emergency service.** Schools are told in writing that Traqbus does not replace 112 or
   the state control room, and staff should call 112 for a real emergency.
8. **Phone-only buses** (no hardware) get the same flow from an in-app crew SOS (not built).

## Approval (2026-12-12)

- Point 1 approved: dispatchers and that trip's crew only, never parents.
- Point 2 changed: no automatic escalation timer for now. The crew decides whether to escalate
  (for example to the transport in-charge or 112). Acknowledgement by a dispatcher is still recorded.
  Revisit automatic escalation after the pilot, with real false-alarm rates.
- Points 3 to 8 approved as proposed.

## Consequences

This needs an incident record (#97), dispatcher push and SMS, and a per-school escalation
contact. SMS needs a provider (MSG91 or similar; DLT registration in India takes days). Until
this is approved and built, a panic reaches only the state backend and our logs. The pilot
schools must be told this plainly.

## Implementation (first slice, PR on feat/panic-incidents)

Built:
- Incidents (migration 015). A live panic press opens one, or joins the vehicle's open
  incident if that was last pressed within 10 minutes (point 5). It happens in the same
  statement that stores the press, so neither is stored without the other. A press after
  resolution opens a new incident.
- Buffered presses are listed as delayed and never raised as live (point 4).
- `GET /v1/incidents`, `POST .../acknowledge` and `POST .../resolve`, for dispatchers only
  (point 3). Resolution is genuine, accidental or test, with an optional note.
- The record is kept: no deletes, a resolved incident is never changed, and an acknowledgement
  keeps its first person and time. A trigger enforces this; runtime grants are column-level.
- School office app: a red alert at the top, checked every 10 seconds, with the bus in the tab
  title. It has acknowledge and close controls, a last-position link and the 112 line (point 7),
  in English and Hindi.

Built in the second slice:
- The trip's crew sees open, acknowledged incidents on their own running trip (point 1, as
  decided below: option b). GET /v1/incidents
  returns a small, read-only shape for crew. The crew apps check every 15 seconds on the trip
  screen, show a red banner (check the bus; you decide on the transport in-charge or 112; whether
  the school office has seen it) and a Call 112 button. The phone vibrates when a new incident
  appears. With the screen off, the background location task (which runs on every crew trip)
  checks at most every 15 s after its upload, and posts a high-priority notification on a
  "panic" channel. The channel vibrates and shows on the lock screen. One incident alerts once
  across the banner and the notification. Notification permission is asked at trip start;
  refusing it leaves the banner. Not yet verified on a real phone: see the pilot notice.

Not built yet:
- Dispatcher push or SMS. The alert reaches a dispatcher only while the school office app is
  open. Schools must be told this plainly (see Consequences).
- Our own on-call alert when nobody has acknowledged (point 6).
- The crew SOS for phone-only buses (point 8).
- Incident timeline (#97).

Review fixes (round 1):
- A per-vehicle lock serialises presses, so two at once open one incident. The test fails
  without it.
- A trip is linked only when exactly one is active on the bus.
- The database stamps every time, so nothing can be backdated.
- The opening position is kept, and the latest is stored beside it.
- Acknowledged and resolved by must be a dispatcher of the school (foreign key).
- The alarm repeats until acknowledged. If the browser blocks sound, the panel says so and offers
  a button that turns it on.

Notes for later work:
- A dispatcher who has responded to an incident is a foreign key target. Remove members with
  school_members.revoked_at (see releases/remove-access.md), never DELETE.
- The runtime role can still set presses. device_events holds the real presses.

Open for the Head of Engineering:
- Incident data has no retention or erasure path. The trigger blocks DELETE for every role,
  including the owner. Decide a retention period for incident locations. The location purge
  ([retention.md](../releases/retention.md), #107) keeps the fixes and positions of an open
  incident's trip or bus, and deletes them by the normal 90-day window once it is resolved.
- A vehicle gets a new incident after 10 idle minutes, even if the older one is still open. The
  alternative is one unresolved incident per vehicle.
- Crew contact data for the alert (new staff personal data), tracked in an issue.

Open for the Head of Engineering (from the first-principles review of the crew alert, PR #174):
- A child may press the button because of the driver or attendant. The crew alert tells that
  person within 15 seconds. Options:
  - (a) Keep the approved rule: the crew are alerted at once.
  - (b) Alert the crew only after a dispatcher acknowledges, so the school office has seen it
    first.
  - (c) Alert the crew after a short delay.
  Decided 2026-12-12 by the Head of Engineering: (b). The crew of the trip are alerted once a
  dispatcher acknowledges, so an adult at the school sees every press first. The school office
  app says that acknowledging alerts the crew. Consequence: if nobody in the office acknowledges,
  the crew are not alerted by Traqbus. The pilot notice says so. A Silence alarm button stops
  the sound on that computer without acknowledging, so a dispatcher never has to alert the crew
  just to stop the noise.
- Only the trip's crew_id user is alerted (usually one phone). If the driver holds that phone,
  the attendant may never see it. The copy now opens with "If you are driving, stop safely first".
