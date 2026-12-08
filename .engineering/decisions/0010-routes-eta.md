# ADR 0010 · Routes, stops, ETA and bus-near alerts

**Status** Proposed; the thresholds below need Head of Engineering approval. They are constants in
one module (`apps/api/src/eta/eta.ts`), so changing them is a one-line change.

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
  - Bus-near alert fires once per trip and stop when the ETA is at most 5 minutes or the bus
    is within 1 km along the route, whichever comes first.
- **Alerts.** A background evaluator (PR 3) computes ETAs for active trips with a route and
  enqueues `bus_near` in the existing outbox. The dedupe key is `bus_near:{trip}:{stop}`, and
  the audience is the guardians of students assigned to that stop. The location hot path is
  untouched.
- **Modularity.** `eta.ts` is pure (no I/O). Road-network ETA (OSRM or GraphHopper) or
  learned per-segment times from past trips can replace it later behind the same function.

## Consequences

ETA quality is limited by straight-line paths: sharp detours read as off-route and fall back
to direct distance. That is acceptable for alerts with a 5-minute window. It is not
turn-by-turn accuracy. Deferred: road-snapped paths, learned segment times, per-school
thresholds, morning versus evening direction (a separate route record for now), and
skipped-stop detection.
