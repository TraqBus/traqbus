# 0016 — Hardware ingestion (#92) and client token seam (#91)

One combined security + first-principles reviewer (token-budget mode, 2026-12-08).

- #91: Approve. Client-sent role/school are rechecked server-side against DB membership. Confirm CORS allows authorization and traqbus-* headers before the prod flip (tracked with #93).
- #92: Conditional, fixed:
  - Far-future capturedAt could pin a frozen "fresh" position: rejected beyond now+60 s on write, filtered on read.
  - Positions from revoked devices: hidden on read.
  - vehicle_positions now has a composite FK to the device's own school and vehicle.
  - Same-millisecond conflicting reading is dropped as a duplicate: documented.
- Deferred, tracked:
  - Rate limiting on the unauthenticated ingest route and silent-device alerts (#98).
  - Position retention policy (new issue).
  - Per-trip source audit (#100).
  - AIS-140 TCP gateway (#95).
- First principles: one declared source per trip is the right V1 call. Silent failover would hide which data a compliance claim rests on.

Verification: integration 25/25 on postgres:18 (adds far-future and revoked-device cases), tsc clean. Load smoke on the same build: 200 device writes/s p95 16 ms, 400 guardian reads/s p95 6 ms, 0 errors.
