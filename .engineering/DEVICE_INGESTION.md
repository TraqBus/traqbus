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
