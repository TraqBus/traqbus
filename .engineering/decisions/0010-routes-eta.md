# ADR 0010 · Routes, stops, ETA and bus-near alerts

**Status** Approved by Head of Engineering (2026-12-09) with one change: each guardian chooses the
alert lead time (5, 10, 15, 20 or 30 minutes, default 10) instead of a fixed 5 minutes. Stop name
and ETA in the push title, 10 s evaluation and a 30 s device report cadence are approved.
Constants live in `apps/api/src/eta/eta.ts`.

## Context

Parents want to know when to walk to the stop, not just where the bus is. Every competitor
in the feature map ships stop ETAs and a "bus is near" alert (#114). We have trips with a
student roster and live positions from phone or device, but no notion of a route or stop.

## Decision

- **Data.** A school has `routes`. A route has ordered `route_stops` (name, latitude,
  longitude). `student_stops` assigns a student to one stop on a route. A trip may reference a
  route (`trips.route_id`, optional); trips without a route behave exactly as today.
- **ETA method, pilot.** The route path is the straight line between consecutive stops. The
  bus position is projected onto that path to get progress in metres. Remaining distance to a
  stop is the along-path distance multiplied by a detour factor for real roads. Time is that
  distance over recent speed, plus a dwell time for each stop in between. If the bus is more
  than 300 m from the path (depot, detour), the next stop's distance is measured directly.
  The estimate is labelled `route` or `direct` and is never shown when location is stale.
- **Proposed defaults (need approval).**
  - Detour factor 1.3. Indian urban road distance is roughly 1.3 to 1.4 times the straight line.
  - Speed is measured over the last 3 minutes, clamped to 10 to 50 km/h. Default 20 km/h when
    there is not enough history.
  - 30 s dwell per intermediate stop.
  - A stop counts as reached within 50 m of it along the path.
  - Bus-near alert fires once per trip, stop and chosen lead time when either the route ETA is
    within that guardian's lead time (default 10 minutes; GET/PUT /v1/alert-preferences),
    or the bus is within 800 m of the stop in a straight line and has closed in by at least
    10 m on each of the last two steps (three fixes). No alert fires from a position older
    than 30 s. The geofence does not depend on snapping the bus to the path, so a
    wrong snap cannot swallow an alert, and a stop the bus is moving away from never fires.
  - Progress along the path only advances as fast as the bus could travel (50 km/h plus
    300 m), so a single bad snap cannot mark later stops reached. ETA distances include the
    1.3 factor; the 800 m geofence is straight-line.
- **Alerts.** A background evaluator (PR 3) computes ETAs for active trips with a route and
  enqueues `bus_near` in the existing outbox. The dedupe key is `bus_near:{trip}:{stop}`, and
  the audience is the guardians of students on that trip whose stop on the trip's own route is that stop (joined through trips.route_id, never any route the student rides). The location hot path is
  untouched.
- **One push per stop per trip per lead time.** A delay after the alert sends no second push; the
  live ETA in the app covers it. The push names the stop and the ETA ("Bus is about 10 min from
  Park Gate"; "Bus is almost at Park Gate" when only the geofence fired) and reads the
  same for a morning pickup and an evening drop-off, so a guardian with children at two stops
  can tell the alerts apart. Children marked absent are still alerted until boarding (#115)
  exists.
- **Recipients are decided once.** The evaluator names each guardian in the alert row (key
  bus_near:{trip}:{stop}:{guardian}:{phase}), so a preference change mid-trip neither repeats nor
  drops an alert. Guardians with a lead of 15 minutes or more also get one follow-up at 5 minutes,
  because a 20 to 30 minute straight-line estimate drifts; it is sent whenever the first alert
  estimated 10 minutes or more (so every "roughly" promise is kept), otherwise recorded as covered. Estimates of 15 minutes or more are rounded to 5 and worded "roughly"; minutes are
  reduced by any delivery delay at send time; a geofence-only alert says "almost at". The
  preference is per guardian per school; per stop or per child is deferred. A guardian who shortens
  their lead after their alert went out gets no further alert for that stop on that trip.
- **Deletion is explicit.** Removing a stop with assigned students is refused (409 naming them)
  unless the same edit moves them to a kept stop. A route used by any trip is archived, not
  deleted, so trip history keeps it; saving it again restores it. Nothing is unassigned silently.
- **Dispatcher workflow.** Whole-list writes serve setup and import; single-student moves are
  one call. Crew read routes and stops; the student-to-stop roster is dispatcher-only.
- **Modularity.** `eta.ts` is pure (no I/O). Road-network ETA (OSRM or GraphHopper) or
  learned per-segment times from past trips can replace it later behind the same function.

## Consequences

ETA quality is limited by straight-line paths: sharp detours read as off-route and fall back
to direct distance. That is acceptable for alerts with a 5-minute window. It is not
turn-by-turn accuracy. Deferred: road-snapped paths, learned segment times, per-school
thresholds, morning versus evening direction (a separate route record for now), and
skipped-stop detection, and flagging trips that are off-route or stalled for minutes to the
dispatcher (with incidents, #97).
