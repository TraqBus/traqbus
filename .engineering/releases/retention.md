# Location data retention (pilot)

Status: proposed for the V1 pilot (#107). The window and the exceptions below are open for the
Head of Engineering. The public website makes no retention claim, so it does not link here yet.

## Policy

Bus locations are child-linked: they show where a child was on a trip. They are kept for
`LOCATION_RETENTION_DAYS` days after they reach the server (default 90), then deleted.

| Data | Kept | Deleted by |
|---|---|---|
| Phone fixes (`location_fixes`) | 90 days from receipt | `scripts/purge-locations.mjs` |
| Device positions (`vehicle_positions`) | 90 days from receipt | `scripts/purge-locations.mjs` |
| Off route, long stop and too fast alerts (`trip_alerts`) | 90 days from opening | `scripts/purge-locations.mjs` |
| Device health packets (`device_events`, kind health) | 30 days | gateway purge loop |
| Raw gateway captures (`gateway_captures`) | 7 days | gateway purge loop |
| Panic incidents and emergency packets | Kept, no deletion path yet | ADR 0011, open question |
| Stop locations (`route_stops`) | While the route exists | school office |
| Claim refusals, request budgets (abuse limits) | 1 day, 1 hour | `scripts/purge-locations.mjs` |

Exceptions: the purge never deletes

- fixes of a trip that is still `active` (it can still be ended, which counts its fixes), and
- fixes of a trip, or positions of a bus, with an open (unresolved) panic incident. Once the
  incident is resolved, the next run deletes them if they are past the window.

## Running it

The API's runtime role has no DELETE on location tables, so the purge runs as the schema owner,
once a day, at night (IST):

```
DATABASE_URL=<owner url> LOCATION_RETENTION_DAYS=90 node scripts/purge-locations.mjs
```

It deletes 1000 rows per statement, each statement committing on its own, so locks stay short and
a stopped run loses nothing; run it again. It prints one JSON line with the counts per table.
Index `received_at` on both tables comes from migration 017.

Production schedule (not yet set up, command not verified against flyctl): a Fly scheduled machine from the API image (the Dockerfile
copies the script), with the owner URL as a secret on that machine only:

```
fly machine run <api image> node scripts/purge-locations.mjs --schedule daily \
  --env LOCATION_RETENTION_DAYS=90 -a <app>
```

Until that exists, run it by hand after each week of the pilot and keep the printed counts.

## Not covered

- Backups. Deleted rows stay in database backups until they expire (Neon point-in-time history).
  Their retention must not be longer than this window, or the policy should say so.
- A trip left `active` forever keeps its fixes. Ending stale trips is a separate job.
- Per-child deletion on request (a parent asks for their child's data to go). Location is stored
  per trip and bus, not per child, so this needs its own decision.

## Open for the Head of Engineering

1. **The window.** 90 days covers a school term's complaints and disputes. Transport rules in
   some states ask schools to keep trip records; whether that includes raw positions, and for
   how long, is not verified. The website says Traqbus "keeps a time-stamped record of trips,
   crew, vehicles, locations and boarding marks"; with this purge, locations older than 90 days
   are gone. Decide the window, and whether that sentence needs to change.
2. **Incident evidence.** Panic incidents and emergency packets are kept with their locations
   indefinitely (ADR 0011). Decide a retention period for them, and whether fixes around a
   resolved genuine incident should be kept longer than 90 days.
3. **Who runs it.** A scheduled machine with owner credentials, or a narrower purge role with
   DELETE on the two tables only. The narrower role is safer; it needs one more grant file.
