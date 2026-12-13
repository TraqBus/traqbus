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
| Invitations, invite code, first sign-in, onboarding parents and crew | | [ADR 0014](decisions/0014-invitations.md) · [migration](../apps/api/migrations/016_invitations.sql) · [API](../apps/api/src/invitations/invitations.ts) · claimant in [auth](../apps/api/src/auth.ts) · [integration cases](../tests/integration/invitations.test.mjs) · [school office panel](../apps/admin/src/InvitePanel.tsx) with bilingual slips · code entry ([parent web](../apps/parent/src/claim.tsx), [crew web](../apps/crew/src/claim.tsx)) in the sign-in gate, plus add-a-child in the parent app · native crew app: [phone or email code sign-in](../apps/crew-mobile/src/signInFlow.ts), [gate](../apps/crew-mobile/src/Gate.tsx), [token for the background task](../apps/crew-mobile/src/auth.ts) (not yet run on a device or against a real Clerk instance). Native parent app: no sign-in yet (#109, see ADR 0014 Q3). Parent slips are not to be printed yet (releases/sellable-pilot.md). |
| Compliance, per-bus documents, fitness, permit, insurance, PUC, driver licence, police verification, attendant | | [ADR 0015](decisions/0015-state-compliance.md) · [migration](../apps/api/migrations/018_vehicle_compliance.sql) · [profiles](../apps/api/src/compliance/profiles.ts) · [routes](../apps/api/src/compliance/http.ts) · [integration cases](../tests/integration/compliance.test.mjs) · [school office panel](../apps/admin/src/CompliancePanel.tsx) with [CSV export](../apps/admin/src/compliance-export.ts) · monthly state report: [query](../apps/api/src/compliance/report.ts), CSV and A4 print in the same panel · [VAHAN lookup seam](../apps/api/src/compliance/vahan.ts) (VAHAN_PROVIDER, manual by default, no real provider) |

When code lands, add links to each feature’s normal UI/route or command entry point, owning module, contract, and behavior test. Link the relevant ADR if the feature relies on a decision that may surprise a maintainer. Use one row per workflow rather than one row per field. Update links in the same change that moves or adds the entry point.

For decision history start at the [decision index](decisions/README.md). For current work start at [current state](CURRENT_STATE.md).
