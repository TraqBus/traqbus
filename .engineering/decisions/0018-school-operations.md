# ADR 0018 · School operations

**Status** Built 2026-12-20. The Head of Engineering asked for most of the missing features in the market feature list, smallest version first, with one reviewer instead of the review loop. The choices below are proposed until confirmed.

## What was added

- **Records:** school details and session, drivers and conductors, bus seats, usual route and out of use, stop times, adding and correcting one student, papers (PDF or photo) on a bus or staff member.
- **Office board:** live map, off route, long stop and too fast alerts, bus problems from the crew, who has checked in.
- **Messages:** to all parents, a route, a bus or one child. Parents are pushed and read them in the app.
- **Complaints:** a parent writes one, with a photo on the web; the office replies and closes it.
- **Crew:** check-in, stops, school phones, bus problems, SOS.
- **Reports:** trips, routes, attendance, missed pickups, late trips, problems and alerts, complaints, as a table and CSV.

Code: `apps/api/src/school/operations.ts` (one table of endpoints), `reports.ts`, migration 029.

## Choices

1. **Push text.** A message push says only that the school sent a message. The words may name a child and pushes pass through Expo.
2. **Absent is now pushed** to the child's parents. ADR 0012 had left it out.
3. **SOS from the crew app** joins the panic incidents of ADR 0011: same alarm in the office, same record, same audit. The office must have Traqbus open to hear it. It never calls 112.
4. **Phone numbers.** Parents and crew see the school's two numbers. Parents never see a driver's number, and crew never see a parent's.
5. **Alerts are for the office only** and set wide: 1 km off the straight line between stops for 2 minutes after the bus joined its route, 10 minutes standing still, 5 km/h over the school's limit three readings in a row. They are hints, not evidence.
6. **Files stay in Postgres**, 2 MB each. A complaint or problem photo cannot be deleted by the office. Photos are re-encoded in the browser, which drops their GPS tags. ADR 0017 says no student photos: a parent can still photograph a child in a complaint.
7. **A usual bus is only a default.** A trip names its own bus and crew. Only the trip's bus is shown as today's bus.
8. **Maps.** The office map loads tiles from OpenFreeMap, as the parent app does. The tile server sees the map area, not the bus or the school.

## Not built

- Office sub-roles and inviting dispatchers: ADR 0017 keeps office accounts with Traqbus operators.
- History beyond 90 days of locations: ADR 0017. Trips, attendance and reports are kept.
- Branches, plan limits, white label, integrations, online payments, turning push types on and off per school.
- Photos from the phone apps.

## Open

- Retention of files, complaints and messages. Nothing deletes them yet; a period is needed before the pilot.
