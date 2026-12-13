# Feature-to-code index

Use the [coverage CSV](../base_docs/Traqbus_Architecture_Pack/Feature_Coverage.csv) for matrix terms and feature IDs. This file is the entry point for shipped behavior. There is no product code in this workspace yet.

| Search terms | Matrix IDs | Owner / status |
|---|---|---|
| Guardian link, child stop assignment | F029, F053 | Identity and planning · proposed |
| Start trip, end trip, dispatch status | F039, F050, F062 | Trip execution · [domain](../apps/api/src/trips/trip.ts) · [HTTP handler](../apps/api/src/trips/http.ts) · [PostgreSQL](../apps/api/src/trips/postgres.ts) |
| GPS sharing, buffer, offline, stale location | F074, F123, F173 | Replay and latest fix implemented in the store. [Integration cases](../tests/integration/trip-http.test.mjs). Device sync pending. |
| Guardian live bus view | F037 | Guardian experience · proposed |
| Manual delay, delay reason | F122, F132 | Trip execution · optional in pilot |
| Pickup/drop attendance | F008, F020 | Attendance · deferred module |
| Panic button, SOS, emergency incident | | Incidents · [ADR 0011](decisions/0011-panic-response.md) · opened in [device ingest](../apps/api/src/devices/ingest.ts) (recordEvent) · [API](../apps/api/src/incidents/incidents.ts) · [school office panel](../apps/admin/src/PanicPanel.tsx) · crew banner ([mobile](../apps/crew-mobile/src/PanicBanner.tsx), [web](../apps/crew/src/PanicBanner.tsx)) · [integration cases](../tests/integration/incidents.test.mjs). Push/SMS and crew SOS pending. |
| Invitations, invite code, first sign-in, onboarding parents and crew | | [ADR 0014](decisions/0014-invitations.md) · [migration](../apps/api/migrations/016_invitations.sql) · [API](../apps/api/src/invitations/invitations.ts) · claimant in [auth](../apps/api/src/auth.ts) · claim throttle per login (#194, [migration 017](../apps/api/migrations/017_limits_retention.sql)) · [integration cases](../tests/integration/invitations.test.mjs) · [school office panel](../apps/admin/src/InvitePanel.tsx) with bilingual slips · code entry ([parent web](../apps/parent/src/claim.tsx), [crew web](../apps/crew/src/claim.tsx)) in the sign-in gate, plus add-a-child in the parent app · native crew app: [phone or email code sign-in](../apps/crew-mobile/src/signInFlow.ts), [gate](../apps/crew-mobile/src/Gate.tsx), [token for the background task](../apps/crew-mobile/src/auth.ts) (not yet run on a device or against a real Clerk instance). Native parent app: no sign-in yet (#109, see ADR 0014 Q3). Parent slips are not to be printed yet (releases/sellable-pilot.md). |
| Rate limits, 429, backpressure, device health, silent tracker | | [ADR 0009](decisions/0009-hardware-ingestion.md) (rate limits section) · [budgets](../apps/api/src/ingest-limits.ts) used by [trip fixes and guardian reads](../apps/api/src/trips/http.ts) and [device ingest](../apps/api/src/devices/ingest.ts) · gateway per-unit limit in [server.ts](../apps/api/src/gateway/server.ts) · silentOnTrip in [fleet](../apps/api/src/devices/fleet.ts) and the [Vehicles panel](../apps/admin/src/FleetPanel.tsx) · [integration cases](../tests/integration/ingest-limits.test.mjs), [gateway case](../tests/integration/ais140-gateway.test.mjs) |
| Location retention, purge, delete old locations, LOCATION_RETENTION_DAYS | | [policy](releases/retention.md) · [purge script](../scripts/purge-locations.mjs) · [integration cases](../tests/integration/purge-locations.test.mjs) · schedule not set up yet |
| Web look and feel (shared theme, school office tabs) | | [theme](../packages/ui/theme.css) · [admin tabs](../apps/admin/src/App.tsx) · imported from each web app main.tsx |

When code lands, add links to each feature’s normal UI/route or command entry point, owning module, contract, and behavior test. Link the relevant ADR if the feature relies on a decision that may surprise a maintainer. Use one row per workflow rather than one row per field. Update links in the same change that moves or adds the entry point.

For decision history start at the [decision index](decisions/README.md). For current work start at [current state](CURRENT_STATE.md).
