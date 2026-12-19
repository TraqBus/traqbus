# ADR 0019 · The remaining must-have features

**Status** Built 2026-12-20 on the Head of Engineering's instruction to finish the must-have list. One reviewer read the first part (ADR 0018) and its findings are fixed here. The choices below are proposed until confirmed.

## What was added

- **Temporary route changes:** the office closes a stop, or changes a route, for some days and may name another stop of the route to use. Parents of the route get the office's words.
- **Holidays**, a day a parent says their child will not ride, 30 days of trip history, and a stop change request (a kind of complaint).
- **Messages at a set time**, up to 60 days ahead, that can be taken back before they go.
- **Parent notifications** a school can turn off: trip started, trip ended, boarded, dropped, absent.
- **Office accounts** that may only look, run transport, or manage everything. A plan sets how many. A person with several schools sees a campus summary.
- **Vehicle check** at crew check-in, bus maintenance dates, directions to each stop.
- **Reports and lists:** complaint summary, bus use, crew; students, staff, fleet and stops as CSV.

Code: `apps/api/src/school/{planning,messages,office,reports}.ts`, migration 030.

## Choices

1. **Office accounts stay with Traqbus operators** (ADR 0017). The API cannot write a role or a plan; `scripts/office.mjs` does. The office app shows them.
2. **One gate for office roles.** `officeGate` wraps sign-in, so it covers every endpoint, old and new: a viewer may only read; transport staff may do everything except school settings (the speed limit too) and removing people.
3. A change cannot send children to a stop that another change closes on the same days, and the route editor will not remove a stop that a change uses.
4. **One rule for "which stop today".** The SQL function `stop_on` answers it for the parent's app, the arrival estimate, the bus-near alert and the crew's list. A change never edits the route itself.
5. **A closed stop with no replacement** means that child has no stop that day: no estimate and no bus-near alert. The app says so and asks the parent to call the school.
6. **A parent saying "not riding" never marks attendance.** The crew's own mark is the record.
7. **Who gets a scheduled message is fixed when it is written.**
8. **Cancelled, late, changed and lost-signal notifications always go.** A school cannot turn them off.
9. **A holiday warns, it does not block.** The office may still run a trip that day.
10. **An edited retry is refused, not dropped.** If the first version arrived, the app says so and lets the person send the new one.

## Not built

They need a vendor, hardware or a decision: SMS and WhatsApp, RFID, NFC and face or finger attendance, online fee payment, white label, route optimisation, outside integrations, history length by plan, photos from the phone apps, marking a student as left, a driver profile for parents.
