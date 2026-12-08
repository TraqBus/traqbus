# Connecting a GPS device or vendor feed

For schools with an AIS-140 VLTD or an existing GPS vendor. Decision record: ADR 0009.

## 1. Provision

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
  future-dated, null-island and bad-checksum packets are dropped. Login and health packets are
  parsed and not stored yet. EPB (panic) raises an `emergency` log event. Incident handling is
  tracked in #97.
- **Security:** the protocol has no device credential, so the IMEI is the identity. The gateway
  fails closed: it disconnects unknown, revoked and non-AIS-140 ids, and ignores an IMEI switch
  mid-connection. Anyone who knows a registered IMEI and the gateway address could inject
  positions. Mitigations, strongest first:
  1. `GATEWAY_ALLOW_ADDRESSES` set to the SIM provider's APN range.
  2. Private APN or VPN from the SIM vendor.
  3. Anomaly checks (#106 speed sanity).
  Keep the gateway port out of public docs.
- **Limits (defaults):** 50 connections per source address; 15 s to send a first valid location or be dropped; 5 min idle; 6 h max lifetime (units reconnect); 120 positions per minute per unit; reading pauses above 500 queued packets; unknown IMEIs are negatively cached for 60 s; the device is re-checked for revocation every 5 min. Each closed connection logs stored and dropped counts by reason.
- **Before the first real unit:** capture real packets from that vendor and confirm the field order, UTC vs IST time, the EPB layout (the default EPB map is from the standard and unverified), and whether the unit expects a login ACK (not sent today). Wire the Fly TCP service, set the allowlist, and alert on drops and unknown IMEIs.
- **Vendor profiles:** vendors differ in field order and header names. `DEFAULT_PROFILE` in
  `gateway/ais140.ts` follows the AIS-140 location table. For each new vendor, capture 20 real
  packets, add a profile with a test, and never edit the parser for one vendor.
- **Simulator:** `npm run sim:ais140 -- 127.0.0.1 5023 <IMEI> 60 5000` streams a loop around
  Jaipur. Use it for demos and soak tests.
- **Deploy:** run it as a separate Fly process group with a TCP service on the gateway port
  (Fly supports raw TCP). This is not wired into `fly.toml` yet. Do it when the first unit is
  installed.
