# ADR 0009 · Hardware location ingestion

**Status** Council recommends; approval pending (Head of Engineering). Answered in [ADR 0017](0017-hoe-answers-2026-12-18.md).

## Context

Phone GPS stays the default (no mandatory hardware). But several states require AIS-140 VLTDs
with panic buttons on school buses (CMVR Rule 125H; Maharashtra 2026 amendment; Bihar 2026
guidelines), and many schools already have a tracker installed. Traqbus must use that data
rather than force a second device, and must never present phone GPS as a substitute for a
legally required device.

## Decision

- **Separate canonical store.** `vehicles`, `tracking_devices`, `vehicle_positions`
  (migration 003), apart from phone `location_fixes`.
- **Device auth, not user auth.** `POST /v1/devices/{deviceId}/positions` with a per-device
  secret (only SHA-256 stored, constant-time compare, identical 401 for unknown, revoked or
  wrong secret). Batches of up to 100, idempotent on `(deviceId, capturedAt)`.
- **Explicit source per trip.** `trips.location_source` is `phone` or `device`, and device
  trips need a `vehicle_id`. The guardian view reads exactly one store, so sources never
  compete silently and there is no automatic failover from a compliance device to a phone.
- **Honest freshness.** For devices, age is the larger of receive age and capture age (GPS
  time), so a late-uploaded buffered reading is never shown as fresh.
- **Adapters, not forks.** Vendor-feed pull adapters and an AIS-140 protocol gateway translate
  into the same push contract (or call `deviceStore().record()`), so the core never learns a
  vendor format.

## Consequences

Pilot schools can choose phone, device, or both (per trip). Deferred and tracked: admin UI
for vehicles and devices, the AIS-140 packet gateway (TCP, NMEA/state formats), vendor pull
adapters, panic-event ingest, device-health alerts, and per-device rate limiting.

## Rate limits and device health (#19, #98), proposed 2026-12-13

Built for the pilot; the numbers are open for the Head of Engineering.

- **Budgets in PostgreSQL.** Crew fixes (per trip and per crew login), HTTPS device batches (per
  device) and guardian trip reads (per guardian login) each get a burst of 30 requests, then 1 per
  second (GCRA in `ingest_budgets`, [ingest-limits.ts](../../apps/api/src/ingest-limits.ts)). The
  limit holds across API instances. Over it: 429 with `Retry-After: 1`, nothing stored. The crew
  queue keeps a refused fix at its head and resends on its next pass, so no fix is lost.
- **Gateway.** Live positions per unit, across its connections to one gateway process: a burst of
  30, then 1 per second. Buffered history keeps its per-connection budget. Panics are never rate
  limited or dropped (the old cap of 60 stored panics per connection per minute is gone).
- **Device health.** `GET /v1/vehicles` flags an active unit silent for over 10 minutes during a
  trip that has run at least 10 minutes (`silentOnTrip`); the admin Vehicles panel shows a warning
  line in English and Hindi and reloads every minute.

Open:

1. **Replay after an outage.** Fixes are sent one per request. Crew phone budgets (per trip and per
   crew login) were therefore set to a burst of 120, then 5 per second, so a phone back from 30
   minutes offline (about 360 fixes) catches up in about a minute. The per-login crew budget is twice that
   (burst 240, 10 per second) so resends of stored fixes, which spend it, never bind. Devices and guardian polling stay
   at a burst of 30, then 1 per second. Confirm the numbers; a batch fixes endpoint (#11) would remove
   the need. No load evidence yet for the extra write per request.
2. **Panic storage is unbounded.** Emergencies are unique per unit and GPS time, but a spoofed
   IMEI could send many distinct times. The source allowlist is the mitigation. Confirm.
3. **Gateway limit is per process.** Fine with one gateway machine; with several, a unit that
   reconnects to another machine gets a fresh budget.
4. **Health alert is screen only.** No push or SMS to the school office when a tracker goes
   silent. Decide whether the pilot needs one.
5. **Clients ignore Retry-After.** The apps retry on their own schedule (crew queue on its next
   pass, parent app every 10 s), which is slower than the limit, so it is harmless today.
