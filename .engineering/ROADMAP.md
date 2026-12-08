# Roadmap

The [two-week commercial release](releases/sellable-pilot.md) owns current scope, delivery dates and release gates. Start with one reliable dated trip.

The [product and architecture review](reviews/0002-product-and-architecture.md) owns the longer sequence: run a school day, operate a pilot, then expand by measured demand. The [stack ADR](decisions/0001-stack-evaluation.md) tracks proposed choices.

## Roadmap and positioning (research 2026-12-08)

## Market snapshot

| Product | Tracking source | What stands out |
|---|---|---|
| BusTrak | Phone, own device, or an existing vendor | 10 s updates, QR boarding, replacement-bus notice, device-offline alerts. Public price of Rs 499/bus/yr |
| Vainu | Conductor phone, alongside a mandated device | Face-check boarding, offline sync, audit log with corrections, wrong-bus alerts |
| Skolbuzz | Phone | 1 km alert, one parent account across schools, announcements |
| Trakom, Tracko, Mappls, Btrack | Hardware with RFID | Over-speed, geofence and RFID attendance. AIS-140 claims |
| Satcop MySchoolRide | Hardware | Driver behaviour (idle, speed, detour) |

Phone-first vendors publish clear FAQs on price, hardware and privacy. Hardware vendors sell on
compliance claims.

## Compliance as the selling wedge

- **CMVR 125H, AIS-140.** Requires a VLTD and a panic button. The device ID is tagged in VAHAN.
- **Maharashtra 2026 amendment.** Requires AIS-140 with a panic button, at least 30 days of
  CCTV, appointed driver and attendant, and a quarterly report to the District School Bus
  Safety Committee.
- **Bihar 2026.** Requires VLTD, panic button, GPS and CCTV.
- **Haryana Safe School Vehicle Policy.** Inspects CCTV, speed governor and helplines.
- **CBSE 2017 circular.** Requires GPS, CCTV, a 40 km/h speed governor and a lady attendant.
- **Delhi and Odisha.** Rules not yet verified.

Our pitch: Traqbus does not replace a mandated device. It ingests that device's data, records
the evidence, and produces the report.

## Table stakes (must have to be credible)

- Live map with ETA and arrival alerts
- Boarding and drop-off notice
- Substitute bus or driver notice
- Routes, stops and trip history
- Over-speed alert
- Hindi and English

## Differentiators

| # | Item | Target |
|---|---|---|
| 1 | Phone plus AIS-140 plus existing vendor in one fleet, source declared per trip (built: ADR 0009) | Pilot |
| 2 | Tamper-evident trip audit log, with corrections layered on records rather than edited in place | Pilot |
| 3 | Per-bus compliance profile (VLTD id, fitness, permit, driver verification, attendant, speed governor, CCTV), with export | Pilot |
| 4 | Panic and incident record with a response timeline | Pilot (device panic ingest later) |
| 5 | Public FAQ, pricing and a plain privacy page (trip-only location, retention) | Pilot |
| 6 | State report templates, starting with the Maharashtra quarterly report | Later |
| 7 | VAHAN and state backend forwarding | Later |
| 8 | Safety scoring (harsh braking, deviation) and a parent trust page | Later |

Open questions to validate in pilot interviews:
- Market share of phone-only tracking.
- Delhi NCR applicability of these rules.
- Whether schools issue the attendant a phone.

## Competitor feature map (what others ship vs Traqbus)

Status: **have** = shipped, **gap** = not built. Target: **P** = 15 Dec pilot, **L** = later.

| Feature | Who ships it | Traqbus | Target |
|---|---|---|---|
| Live map + ETA | all | live position: have. ETA: gap | P |
| Proximity/arrival push alerts (e.g. 1 km) | Skolbuzz, BusTrak | gap (no notifications yet) | P |
| Boarding/drop-off: manual or QR | Skolbuzz, BusTrak | gap | P |
| Boarding by face recognition | Vainu | gap | L |
| Boarding by RFID card | Trakom, Tracko, Satcop | gap | L |
| Wrong-bus / missed-pickup alerts | Vainu | gap (needs boarding) | L |
| Replacement bus/driver notice | BusTrak | gap | P (lite) |
| Routes, stops, route replay | all | gap | P (routes/stops), L (replay) |
| Over-speed, geofence, idle, detour | Trakom, Satcop, Btrack | gap | L (#106 first) |
| Driver behaviour scoring | Satcop | gap | L |
| Device-offline alerts | BusTrak | gap (#98) | P |
| Existing-GPS / AIS-140 ingest | BusTrak (partly) | HTTPS push: have. TCP gateway: gap | P |
| Offline buffering on the phone | Vainu, Campus Go | gap (native crew) | P |
| Audit log with corrections | Vainu | gap (#100) | P |
| Lost-phone revoke | Vainu | server revocation: have. Admin UI: gap | P |
| One parent account, many schools | Skolbuzz | have (membership per school) | done |
| Roster CSV import | BusTrak | gap | P |
| Announcements to a route | Skolbuzz | gap | L |
| Panic button + incident log | Tracko, mandated devices | gap (#97) | P |
| CCTV integration (30-day retention in Maharashtra) | Tracko | gap | L |
| Hindi + English | most | gap | P |
| Automated state compliance reports | nobody seen | gap | L (differentiator) |
| VAHAN / state backend integration | nobody seen | gap | L (differentiator) |
| Native parent + crew apps | all | gap | P |
