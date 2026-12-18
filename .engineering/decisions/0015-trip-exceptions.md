# ADR 0015 · Trip exceptions: cancel, delay, bus or crew swap, absence

**Status** Proposed 2026-12-13. Built for issues #67 and #120 (the "ADR 0013 trip exception state machine" in discussion #30; that number went to the roster import). The open questions below are for the Head of Engineering. Answered in [ADR 0017](0017-hoe-answers-2026-12-18.md).

## Problem

A school day does not always run to plan. A trip is called off, a bus runs late, a bus breaks down and another one goes, a driver is off sick. Before this change the trip lifecycle was scheduled, active, completed, and none of these could be recorded or told to parents.

## Decision (built)

- **Cancel** (`POST /v1/trips/{id}/cancel {reason}`): dispatcher only, scheduled trips only.
  - New status `cancelled`. The capture-session check now reads "scheduled or cancelled exactly when there is no capture session"; completed still needs a final sequence. `cancelled_at`, `cancelled_by` and `cancel_reason` are set together (CHECK).
  - Cancelling again returns the first result unchanged. An active or completed trip gets 409.
  - The crew cannot start or end it, mark attendance on it or report a delay on it (409 "Trip was cancelled"). The crew apps disable Start and say why.
  - Guardians of the trip's students get one `trip_cancelled` push. The reason stays with the school.
  - Discovery and the guardian snapshot show `status: cancelled` (snapshot freshness `unavailable`, no location).
- **Delay** (`POST /v1/trips/{id}/delay {minutes 0 or 5..120, note?}`): the dispatcher or the trip's own crew, while scheduled or active on today's service date in Asia/Kolkata.
  - Zero clears the delay and tells guardians the bus is back on time. Clearing again writes nothing.
  - The latest report replaces the previous one (`delay_minutes`, `delay_note`, `delay_reported_at`, `delay_reported_by` on the trip).
  - The snapshot and the trip list show `delay {minutes, reportedAt}` while the trip is scheduled or active. The note is shown to the school (dispatcher and crew rows) and never sent to parents.
  - Push `trip_delayed` with the minutes. At most one per trip per 10 minutes: a report within 10 minutes of the last delay push is held (`notification_outbox.not_before`), and a newer report rewrites the held push instead of adding one. A held push for a trip that has since been cancelled or finished is dropped at fan-out. Expiry counts from `not_before`.
- **Bus or crew swap** (`POST /v1/trips/{id}/reassign {crewId?, vehicleId?, locationSource?}`, #120): dispatcher, before departure or during a phone-tracked trip.
  - The crew must be a current (not revoked) crew member of the school. The bus must belong to the school. A trip sourced from a bus GPS unit needs a bus with an activated, unrevoked unit. `vehicleId: null` removes the bus.
  - During a phone-tracked trip the dispatcher may assign a replacement bus. The crew, location source and capture session stay the same. Starts and swaps serialize on the destination vehicle and return 409 if another active trip uses it. The fleet list includes activeTripId across all service dates.
  - Push `trip_changed`: "Bus changed to <registration>" for a new bus, "New driver or attendant for this trip" for new crew. Each trip queues at most one change notification per ten minutes. Pending changes keep the latest bus registration and any crew change. Removing a bus also updates guardians. A location-source switch alone sends nothing. An unchanged request writes nothing.
- **Audit**: every cancel, delay and swap writes a row to `trip_exception_events` (who, role, when, kind, before, after as JSON) in the same transaction. The runtime role has SELECT and INSERT only, and a trigger refuses UPDATE, DELETE and TRUNCATE from any role.
- **Absence** stays a manual crew mark ([ADR 0012](0012-boarding.md)). GPS never marks a child absent. An integration test drives a bus past a child's stop to the end of a trip and checks no attendance event exists.
- **Copy**: push titles and the parent and crew screens are in English and Hindi (Hindi is a draft pending a native speaker's review, as elsewhere). Admin trip board: one extra cell per row with Cancel (reason, then a confirm step), Report delay (minutes picker) and Change bus or crew, plus cancelled and late badges.

Migration: `020_trip_exceptions.sql`. Grants: `runtime-grants.sql`. Tests: `tests/integration/trip-exceptions.test.mjs`.

## Second pass (built 2026-12-18, answers in ADR 0017)

- **Cancel reason to parents** (question 2): `POST /v1/trips/{id}/cancel` takes an optional `reasonCode` (`weather`, `breakdown`, `school_closed`, `other`), stored as `trips.cancel_reason_code`. The `trip_cancelled` push body and the guardian snapshot (`cancelReason`) give the picked reason in English or Hindi. No code, or `other`: the general message, as before. The free-text reason still stays with the school. The admin cancel form has a "Reason parents see" picker.
- **Office ends a running trip** (question 4): `POST /v1/trips/{id}/office-end {reason}`, dispatcher, `active` trips only (a scheduled trip is cancelled instead). The trip becomes `completed`, not a new status: parents, reports and the audit chain already understand completed, and the capture-session and final-sequence checks hold because `final_sequence` is set to the highest committed fix (0 with none). `ended_by` and `end_reason` record who and why. Parents get the usual `trip_ended` push, once whoever ends the trip (same dedupe key). Audited as `ended` in `trip_exception_events`; the hash chain logs `trip.end`. If the crew phone comes back, its end call is accepted unchanged and new fixes are refused (409 "Trip is not active"). On that refusal, or when the trip list shows the trip completed, the crew apps stop tracking, drop the queued fixes for the trip, clear it and say "The office ended this trip". Admin: "End trip" on a running row, with a reason and a confirm step.
- **Silent crew phone**: the ETA evaluator tick (single instance through its advisory lock) flags each `active` phone trip whose bus has no active tracker, once it has run 5 minutes (`SILENT_PHONE_MINUTES`) and its newest fix was received over 5 minutes ago (`trips.last_fix_at`, written by each fix under the trip row lock and checked in the flagging UPDATE, which Postgres rechecks after waiting on that lock, so a fix committed meanwhile is never missed). It sets `trips.signal_lost_at` and queues one `trip_signal_lost` push to the trip's guardians (dedupe key carries `signal_lost_at`), at most one per trip per 20 minutes. A fix captured in the last 2 minutes clears the flag (an old backlog replayed late does not), so a later loss alerts again after the cool-down; ending the trip clears it too. No "restored" push to parents. The admin trip board shows "Bus location not updating" (`signalLost`, dispatchers only). Parents keep the last position, and now also the last ETA while the position is stale; both apps say "Last estimate ... It may be out of date" and "Last updated N min ago". A push queued before the trip ended is dropped at fan-out.
- Not built: crew push notifications, vehicle retirement, takeover of a running trip by another phone or a tracker (ADR 0017, provisional).

Migration: `025_trip_reasons_silent.sql`. Tests: `tests/integration/dead-phone.test.mjs`.

## Open questions for the Head of Engineering

1. **Mid-trip capture handover.** Should a future version let crew or a hardware tracker take over the capture session?
2. **Cancel reason and delay note to parents.** Answered (ADR 0017): parents see a reason picked from a fixed list; free text stays with the school. Built, see second pass.
3. **Vehicle retirement.** Should vehicles get a retired state in addition to the running-trip check?
4. **Cancel a running trip.** Answered (ADR 0017): the dispatcher can end it; parents hear "trip completed". Built, see second pass.
5. **Crew notice.** The old and new crew are not pushed when a swap or cancel happens (crew have no push yet). They see it on the next trip list refresh.
