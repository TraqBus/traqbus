# ADR 0016 · State compliance: bus profiles, monthly report, VAHAN seam, trip audit log

**Status** Proposed 2026-12-13. Built for the V1 pilot (Delhi, Haryana, Odisha): per-bus compliance profile (#99), monthly report (#128), the VAHAN provider seam (#129) and the tamper-evident trip audit log (#100). No government integration exists. The open questions below are for the Head of Engineering. The rules for the pilot states are not yet verified (#105), so nothing here claims that a school is compliant.

## Problem

The roadmap's compliance wedge ([ROADMAP.md](../ROADMAP.md#compliance-as-the-selling-wedge)) is that Traqbus records the evidence a school bus needs and produces the report. Schools keep fitness, permit, insurance and PUC papers, driver licences and police verification on paper or in spreadsheets, and find out about an expiry at an inspection. We also have no access to VAHAN (the national vehicle register) or to any state emergency response backend.

## Decision (built)

### Per-bus compliance profile (#99)

- For each vehicle the school records ten documents: registration certificate, fitness certificate, permit, insurance, PUC, speed governor certificate, GPS (AIS-140) device certificate, CCTV, first aid box and fire extinguisher. Each has a number, an issue date and an expiry date, all optional.
- Driver and attendant: name, licence number and expiry, police verification date, medical check date. One of each per bus. They are free text, not linked to crew accounts: the driver often has no Traqbus login.
- Each save is a new revision in `vehicle_compliance_versions`. Nothing is edited or deleted (trigger and grants), so a past month's report can be rebuilt and a change is visible later. Clearing a profile saves an empty revision. Who saved it is recorded.
- Dispatchers of the school only (same auth as incidents and invitations). API: `GET /v1/compliance`, `PUT` and `DELETE /v1/compliance/vehicles/{vehicleId}`.
- Admin "Compliance" panel: one table row per bus. Red: expired. Amber: expires within 30 days (inclusive), counted in India dates. The status is also written in words, so colour is not the only signal. CSV export, one row per bus, every document with its status, safe for Excel.

### Monthly report (#128)

- `GET /v1/compliance/report?month=YYYY-MM`, per vehicle, for an India calendar month:
  - **Trips run:** trips started (active or completed) with a service date in the month, by the bus chosen at publish. Trips run with no bus chosen are counted once for the school, not per bus.
  - **Distance:** straight-line segments between consecutive positions of one source during an active trip window on one India day. Tracker positions outside those windows are excluded. If a historical trip has no recorded start or end, its GPS totals are unavailable. Per trip window and day, the tracker with the most usable segments wins, else the crew phone, so the same road is not counted twice. A segment faster than 150 km/h is a GPS jump and dropped (both segments around it, so the total errs low). It reads lower than the odometer.
  - **Over-speed events:** a run of consecutive readings above the limit spanning at least ten seconds counts once. Missing speeds, a new trip window or a new India day break a run. With multiple trackers, the report uses the one with the most speed readings in that window and day. The report uses the latest school setting recorded before month end, including for the displayed limit. Default 40 km/h (the CBSE 2017 circular), set per school with `PUT /v1/compliance/settings`. Null when the bus sent no speed (phone trips). The highest speed is shown too.
  - **Panic incidents** opened in the month, by outcome at month end: genuine, accidental, test, or still open.
  - **Documents** and the driver licence: status on the last day of the month, from the profile revision in force then (a renewal saved later does not change an old report).
- The admin can download it as CSV or print it: a print stylesheet shows only the report on A4 portrait with the table header repeated on each page.

### VAHAN seam (#129)

- `apps/api/src/compliance/vahan.ts` defines a `VahanProvider`: `lookup(registration)` returns fitness, permit, insurance and PUC expiry, or nothing. `VAHAN_PROVIDER` selects it:
  - `manual` (default): no lookup. The API reports `vahan: false` and the admin hides "Check with VAHAN".
  - `fixture`: deterministic answers for tests and local runs. Refused under `NODE_ENV=production`, like `AUTH_MODE=fixture`.
  - Any other value stops the server at start.
- `POST /v1/compliance/vehicles/{vehicleId}/vahan` returns the register's answer and saves nothing. The admin shows the dates beside the form; the dispatcher can copy them in and then saves. The school's own papers stay the record. A register answer is evidence to compare, not a replacement.

### Tamper-evident trip audit log (#100)

- `trip_audit_log` (migration 019) holds one hash chain per school. Each row stores `sha256(prev_hash || canonical)`, where `canonical` is the row's own JSON: school, sequence, kind, trip, time (UTC, microseconds) and event. The first row links to 64 zeros.
- Rows are written by database triggers, so no code path can forget to log: trip published (insert), every status change (start, end; `trip.cancel` once trips can be cancelled, `trip.status` for any other), boarding marks, and panic incidents opened, acknowledged and resolved. A press that joins an open incident is not logged (it stays in `device_events`).
- Sequence, time, link and hash are computed by a BEFORE INSERT trigger, never taken from the caller. A transaction-scoped advisory lock per school serialises writers so two cannot link to the same row. Every audited write path takes row locks before this lock and none takes a trip row lock after it, so it adds waiting, not deadlocks.
- Append only: the runtime role has SELECT only. The source-table triggers append with migration-owner privileges and a fixed search path, and a trigger refuses update, delete and truncate for every role (like `panic_incidents_keep_record`).
- Check: `GET /v1/compliance/audit` (dispatcher, also a button in the panel) and `node scripts/verify-audit.mjs [schoolId ...]` walk the chain outside the database (Node sha256 over the stored text) and report the first broken link: a missing or reordered row, a wrong link, a wrong hash, or columns that differ from the hashed text.
- Dispatchers can download `GET /v1/compliance/audit/export` and run `node scripts/verify-audit.mjs --file trip-audit.ndjson` without database access. The NDJSON header identifies the school and the head when the download began. Compare the result with a previously saved head to detect a consistent rewrite.
- The chain head at month end is printed on the monthly report. A paper or emailed copy then anchors the chain: rewriting history means the heads no longer match.
- Limits: someone with the owner role can switch the trigger off and rewrite the whole chain consistently from some row on; only an anchor kept outside the database (a printed report, or the proposal in question 8) detects that. Who published a trip is not known to the database (`trips` has no publisher column); the event records the crew, bus and route.

## Proposed: a real integration (not built, needs HoE approval)

**VAHAN lookup.** The Ministry of Road Transport and Highways (MoRTH) runs VAHAN through NIC. Direct API access is given to government bodies and to some licensed entities under data-sharing arrangements (the bulk data sharing policy was withdrawn in 2020; current access is case by case). For a startup the practical route is a licensed aggregator that already holds access and sells per-lookup vehicle verification (RC, fitness, insurance, PUC). Proposal:

1. Pick an aggregator with a written contract that names the purpose (school transport safety compliance), keeps data in India, and lets us store only the four expiry dates and the lookup time.
2. Add a provider case in `vahan.ts` (`VAHAN_PROVIDER=<aggregator>`, credentials from env). Per-lookup cost is charged per click, so lookups stay manual (button), never scheduled, until the HoE sets a budget.
3. Record each lookup (who, when, which plate, answer) so the school can show where a date came from.

**AIS-140 panic forwarding to the state backend.** Under AIS-140 and CMVR rule 125H the tracker itself sends panic and position to the state's Command and Control Centre (or the vendor's backend that the state authorised) when the device is registered against the vehicle in VAHAN. Traqbus receives a copy (ADR 0009, ADR 0011). Proposal: Traqbus does **not** forward panic to a state backend. The mandated device already does; a second, unregulated path could duplicate or confuse a state response. What Traqbus can add is a link: store the state backend's device registration (the device id tagged in VAHAN) on the bus profile, and show in the report whether each bus's mandated device was registered and reporting. If a state asks an operator to forward from its own platform (as some state Emergency Response Support System integrations do for fleet platforms), that would be a per-state adapter behind the same kind of seam, only with a signed agreement.

## Open for the Head of Engineering

1. **Aggregator.** May we approach licensed VAHAN aggregators for a contract (cost per lookup, data retention, DPDP Act consent basis)? Which budget per school per month?
2. **Panic forwarding.** Agree that Traqbus does not forward panic to state backends and relies on the mandated device, or do you want us to ask Delhi, Haryana and Odisha transport departments whether they accept platform forwarding?
3. **Pilot-state rules (#105).** Until verified, should the report and panel avoid the word "compliant" (current copy says "valid", "expired", "not recorded") and carry a note that it is a record, not a certificate?
4. **Report format.** Delhi, Haryana and Odisha have no published template we could find. Is the generic monthly report enough for the pilot, or should we ask the pilot schools which committee or inspector receives it and match that format?
5. **Speed limit.** 40 km/h is the CBSE figure and the default. Should a school be able to set it higher than the state's limit, or should the limit be per state with a school override only downwards?
6. **Crew link.** Driver and attendant are free text per bus. Link them to crew accounts (so a substitute driver on a trip is visible in the report) later, or now?
7. **Police verification and medical expiry.** We store dates only. Should a verification older than a set period (for example one year) be flagged amber? Rules differ by state.

8. **Audit anchor.** The chain head is printed on the monthly report. Should we also publish each school's daily head somewhere outside our database (email to the school, or a public append-only log), so even a database owner cannot rewrite history unseen?
9. **Audit writer.** The runtime role may insert into the log directly (as asked for #100), so a compromised API could add false events, though never alter old ones. Alternative: SECURITY DEFINER triggers and no INSERT grant, so only the source tables can write. Which do you prefer?
10. **Publisher and device events.** #100 also asks for who published a trip and device provisioning or revocation. Add a `published_by` column on trips and log `tracking_devices` changes in the same chain?

## Not done yet

- The report does not include CCTV retention evidence or device health.
- No admin view lists a trip's audit events yet; the log is checked, not browsed.
- No reminders (push or email) before an expiry; the panel is the only signal.
- No upload of scanned papers.

## Evidence

- Integration cases: [tests/integration/compliance.test.mjs](../../tests/integration/compliance.test.mjs) (profiles, school scope, kept revisions, report numbers including the month boundary in India time, over-speed runs, GPS jump, panic outcome at month end, VAHAN seam), [tests/integration/audit-log.test.mjs](../../tests/integration/audit-log.test.mjs) (every event kind under the runtime grants, per-school chains, append only for the runtime role and the owner, 20 concurrent writers, a missing row, an edited row, a re-hashed row, the script). Unit: [tests/vahan.test.mjs](../../tests/vahan.test.mjs). Admin: [CompliancePanel.test.tsx](../../apps/admin/src/CompliancePanel.test.tsx).
- Sources for the proposal are the roadmap research and public descriptions of AIS-140 and VAHAN; none were rechecked for this ADR. Aggregator terms, current VAHAN access policy and each pilot state's panic routing must be confirmed before any build.
