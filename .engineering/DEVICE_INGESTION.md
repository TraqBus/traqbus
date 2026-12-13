# Connecting a GPS device or vendor feed

For schools with an AIS-140 VLTD or an existing GPS vendor. Decision record: ADR 0009.

## 1. Provision

School dispatchers do this in the admin app under **Vehicles and trackers**: add the bus by
registration, then add its tracker (AIS-140 by 15-digit IMEI; a vendor feed or other tracker gets
a secret shown once). The same screen shows when each tracker was last heard from and revokes
one. API: `/v1/vehicles` (OpenAPI).

**AIS-140 activation (operator step).** An AIS-140 unit identifies only by IMEI, so a school could
otherwise claim another school's unit by typing its IMEI first. A unit added in the app stays
*pending* (refused by the gateway) until a Traqbus operator checks its installation certificate
(IMEI, vehicle registration, school) and runs `DATABASE_URL=... node scripts/activate-device.mjs <IMEI>`
(shows the claim) then again with `--yes`. The API role cannot activate. Vendor feeds and other
devices hold a secret and are active at once. A taken id answers only "contact Traqbus support". If a pending claim does not match the certificate
(a school typed another school's IMEI), the operator deletes that pending row (it has no positions)
and the rightful school adds the unit again.

For support work outside the app (active at once):

```
DATABASE_URL=... node scripts/provision-device.mjs <schoolId> <vehicleId> <registration> <deviceId> <ais140|vendor_feed|other>
```

The script prints the device secret once and stores only its SHA-256. Use the device IMEI (or
the vendor's unit id) as `deviceId`. To rotate the secret, revoke the device and provision a
new id.

## 2. Push positions

```
POST /v1/devices/{deviceId}/positions
Authorization: Bearer <device secret>
{"positions": [{"capturedAt": 1765190000000, "latitude": 26.91, "longitude": 75.78}]}
```

- Up to 100 positions per request. `capturedAt` is GPS time in epoch milliseconds.
- The request is idempotent on `(deviceId, capturedAt)`. After a timeout, resend the same batch.
- `capturedAt` more than 60 s in the future gets 400. A second, different reading in the
  same millisecond is counted as a duplicate and dropped. Positions from a revoked device are
  no longer shown.
- The response is `{"accepted": n, "duplicates": m}`. An unknown, revoked or wrong-secret
  device gets the same 401.

## 3. Use it on a trip

Publish the trip with `"locationSource": "device", "vehicleId": "<vehicleId>"`. Parents then
see that vehicle's newest position while the trip is active, with `latest.source: "device"`.
A phone trip on the same vehicle ignores device positions. Ending a device trip uses
`finalSequence: 0`, because there are no phone fixes to reconcile.

## Adapters (planned)

- **AIS-140 gateway.** Accepts the state packet format over TCP from VLTDs and translates it
  to the push call.
- **Vendor pull.** Polls an existing vendor API and calls `deviceStore().record()`.

Neither adapter changes the core contract above.

## AIS-140 units over TCP (gateway)

AIS-140 VLTDs, as required by CMVR Rule 125H, send text packets over raw TCP. They do not use
HTTPS. Most units can report to a second server alongside the state backend. Configure that
second server as the Traqbus gateway's IP and port. The state backend stays first and is never
touched.

- **Process:** `npm run gateway` runs `apps/api/src/gateway/main.ts`, which is separate from the
  HTTP API so device floods cannot starve parents. Env: `DATABASE_URL`, `GATEWAY_PORT` (default
  5023), `GATEWAY_ALLOW_ADDRESSES` (an optional comma list of source IPs).
- **Provisioning:**
  `node scripts/provision-device.mjs <school> <vehicle> <registration> <IMEI> ais140`. The
  device id is the 15-digit IMEI. The printed secret is unused for TCP.
- **Packets:** location packets (NRM, PVT, EPB, TA and ALT in the default profile) are stored.
  Live (L) and history (H) packets are both accepted, idempotent on (IMEI, GPS time). No-fix,
  future-dated, null-island and bad-checksum packets are dropped. Each position keeps its speed
  (dropped if outside 0 to 400 km/h) and whether it was live or buffered.
  - **Health packets** (HLM, HBT) are stored in `device_events` with their raw fields, because
    vendor layouts differ and are unverified; at most 30 per connection per minute, deleted after 30 days.
  - **Panic** (EPB, or the emergency flag) is handled before position checks and rate limits, so
    a panic without a GPS fix or during a flood is never dropped. A live panic raises
    `emergency received` as soon as it is parsed, then `emergency` once the unit is identified,
    both before any write. It is stored once per unit and GPS time, even when replayed, with up to
    3 attempts, and no rate limit applies to it. The emergency ACK (if configured) is sent only after it is stored, so a unit keeps
    resending a panic we failed to save. Emergencies are never purged. Who is alerted and how is a pending decision (ADR 0011, #97).
  - **Last seen:** `tracking_devices.last_seen_at` updates on any packet from a registered unit
    (at most every 30 s, best effort, never blocking ingest), including login and health, so a unit without a GPS fix still shows as alive.
  - **Replies:** a profile may set `ack` templates (login, health, location, emergency, with
    `{imei}`). Replies go only to registered units. The default profile sends none. Only add one
    after a captured packet or the vendor protocol sheet shows the unit needs it.
- **Security:** the protocol has no device credential, so the IMEI is the identity. The gateway
  fails closed: it disconnects unknown, revoked and non-AIS-140 ids, and ignores an IMEI switch
  mid-connection. Anyone who knows a registered IMEI and the gateway address could inject
  positions. Mitigations, strongest first:
  1. `GATEWAY_ALLOW_ADDRESSES` set to the SIM provider's APN range.
  2. Private APN or VPN from the SIM vendor.
  3. Anomaly checks (#106 speed sanity).
  Keep the gateway port out of public docs.
- **Limits (defaults):** 50 connections per source address; 60 s to identify (login, health or location) or be dropped; 5 min idle; 6 h max lifetime (units reconnect); 120 positions per minute per connection, and per unit across its connections a burst of 30 live positions then 1 per second (`positionBurst`, `positionsPerSecond`, #98; per gateway process); buffered history keeps its 3000 per minute per connection; panics are never rate limited or dropped (storage is bounded by the unique GPS time per unit); reading pauses above 500 queued packets; unknown IMEIs are negatively cached for 60 s; the device is re-checked for revocation every 5 min. Each closed connection logs stored and dropped counts by reason.
- **Before the first real unit:** capture real packets from that vendor and confirm the field order, UTC vs IST time, the EPB layout (the default EPB map is from the standard and unverified), and which replies (ACKs) the unit expects. Wire the Fly TCP service, set the allowlist, and alert on drops and unknown IMEIs.
- **Capture mode:** set `GATEWAY_CAPTURE_UNTIL` to an ISO time a few hours ahead and restart the
  gateway. Unverified against a real unit so far. Packets are saved raw, one insert at a time (shed only past a 1000-packet backlog), in `gateway_captures` with what the parser made of it,
  including packets from unregistered units and packets that failed to parse. It stops itself
  at that time or after 20,000 packets (the limit is tested; the time switch is not), and rows are deleted after 7 days (they contain positions).
  Read them with SQL to write the vendor profile.
- **Vendor profiles:** vendors differ in field order and header names. `DEFAULT_PROFILE` in
  `gateway/ais140.ts` follows the AIS-140 location table. For each new vendor, capture 20 real
  packets, add a profile with a test, and never edit the parser for one vendor.
- **Simulator:** `npm run sim:ais140 -- 127.0.0.1 5023 <IMEI> 60 5000` streams a loop around
  Jaipur. Use it for demos and soak tests.
- **Deploy:** run it as a separate Fly process group with a TCP service on the gateway port
  (Fly supports raw TCP). This is not wired into `fly.toml` yet. Do it when the first unit is
  installed.

## Choosing hardware (optional per school)

Hardware is optional. Each trip declares phone or device as its source, and phone GPS stays the
default, so a school without trackers still gets live tracking, ETAs and alerts. Ordinary 4G
trackers and AIS-140 VLTDs enter through the same device contract, so adding a vendor should
need only an adapter (#149), not changes to trips, ETAs or alerts.

A more expensive tracker does not mean more accurate positions. Mostly it buys connectivity,
durability, backup power and extra inputs. Before buying, check:

- Update interval: at most 30 s while moving. This is our requirement (alerts need a position
  under 30 s old), not part of the AIS-140 specification.
- GPS accuracy, and GNSS constellations (GPS plus NavIC or BDS helps in dense areas).
- Backup battery duration, and power-disconnection alerts.
- Ignition detection, tamper detection, SOS or panic input.
- Network fallback (4G with 2G fallback), offline storage and retransmission of buffered fixes.
- An API or protocol we can ingest: raw coordinates with GPS time, plus ignition, battery and SOS events.

AIS-140 compliance is more than a GPS tracker. It needs a certified VLTD with a Type Approval
Certificate, panic buttons, backup power, an embedded SIM, and reporting to the state's
authorised backend. Whether it applies depends on the vehicle's legal classification and the
state; some states may require it for school buses, so confirm with the RTO. A vendor's generic 4G tracker does not make a bus AIS-140 compliant; ask for the TAC.
Vendor adapters and the open questions for Fleettrack are tracked in #149.
- **HTTPS ingest limit (#98):** `POST /v1/devices/{id}/positions` allows a burst of 30 requests per device, then 1 per second, counted in PostgreSQL (`ingest_budgets`, [ingest-limits.ts](../apps/api/src/ingest-limits.ts)) so it holds across API instances. Over the limit: 429 with Retry-After: 1 and nothing stored; the batch is idempotent, so resending is safe.
- **Device health (#98):** `GET /v1/vehicles` sets `silentOnTrip` on an active unit that has sent nothing (any packet) for over 10 minutes while its bus has a trip running for at least 10 minutes (`trips.started_at`). The admin Vehicles panel shows a warning line for each and reloads every minute. No push or SMS alert yet.
