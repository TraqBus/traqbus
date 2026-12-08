# ADR 0009 · Hardware location ingestion

**Status** Council recommends; approval pending (Head of Engineering).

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
