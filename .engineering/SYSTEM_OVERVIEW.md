# System overview

The [existing atlas](../base_docs/Traqbus_Architecture_Pack/Traqbus_Visual_Atlas.html) depicts the proposed system. Start with sheet 01 for boundaries, 06 for the trip lifecycle, 07 for offline recovery, 13 for data ownership, and 14 for scaling. [Editable atlas](../base_docs/Traqbus_Complete_Atlas.excalidraw)

| Area | Owns |
|---|---|
| Identity and school administration | Tenant, campus, assignments of roles, guardian links, sessions and holidays |
| Planning | Versioned routes, stops, schedules, substitutions and dated trip rosters |
| Trip execution | Assigned crew and vehicle, start/end transitions, delays and route changes |
| Telemetry | GPS ingest, historical samples, latest position, freshness and ETA |
| Attendance | Explicit pickup/drop and absence events, audited corrections |
| Communication and safety | Notification intent and delivery, incident acknowledgement, complaints |
| Fleet and reporting | Staff/vehicle records, maintenance, authorized exports and derived analytics |
| Product configuration | Per-tenant entitlements, limits, retention policy and branding |

Parent and admin read views use API snapshots and authorized live subscriptions. Crew writes carry a stable event ID and persist locally until the server confirms a durable outcome. Reports derive from operational records. Keep exports and notification fan-out off the ingest request path. The [blueprint](../base_docs/School_Bus_Architecture_Blueprint.md) has the full proposed boundaries.
