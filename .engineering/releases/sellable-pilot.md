# Commercial v1 · core-first release

**Direction.** Build a greenfield commercial product. The reported live Expo pilot at Banasthali Vidyapeeth informs field requirements. DPS Jaipur is a potential field pilot. The two human builders are the founder and one collaborator, supported by Codex and Claude. The target window is two weeks.

## Scope

| Surface | Required workflow |
|---|---|
| Parent · iOS and Android | School-mediated sign-in and linked children, today’s trip and stop, authorized bus view with explicit freshness and available/complete states. |
| Crew · Android | Sign in, open dated assignment and roster, start/end, share trip-scoped GPS, persist and replay offline fixes, and show tracking failure. iOS is a stretch gated at midpoint. |
| Admin · web | Set up school, role memberships, vehicles, staff and guardian links. Create routes and ordered stops, publish dated assignments and see active/stale/completed trips. |

The five business modules are deferred. Maintain their [future boundaries](../FUTURE_MODULES.md) and use explicit ownership and committed event contracts where needed. Define host extension points when the consumer is understood. Build the smallest core needed to prove the contracts.

## Sequence

1. Days 1–2: approve topology, client stack, and distribution route. Verify the team has signing/account access and a real iOS test device. Define contract, two-tenant fixtures, CI and UI prototypes.
2. Days 3–5: make the three panels carry one dated trip. Bring up signed/internal Parent builds for iOS and Android and Crew for Android early enough to catch device and distribution failures.
3. Days 6–9: verify offline replay, stale state, revocation and closure. Run the core journeys and calibrated initial load. Revisit Crew iOS at midpoint.
4. Days 10–14: run release checks and restore/rollback, resolve blockers and polish the three flows. Track actual distribution availability separately from build readiness. Invite DPS Jaipur to field validate when available.

## Release evidence

- Unit tests cover trip transitions, dedupe and freshness. Integration tests use a real test database and exercise tenant/relationship isolation, retry and revocation. E2E tests cross all three panels and run the Parent app on both target platforms.
- Real-phone checks cover screen lock, network loss and recovery, process restart, permission loss and tracking shutdown. Maintain synthetic fixtures and internal test procedures independent of a school pilot.
- Run k6 against isolated staging with agreed thresholds for bell-time load and reconnect bursts. Capture results against the [workload model](../SCALE.md).
- Rehearse deployment, restore and rollback. Verify privacy/access gates, signing/distribution, observable health, and owned support. Track review and distribution dependencies up front.

[First build contract](../TRIP_SLICE.md) · [Topology ballot](../decisions/0002-product-topology.md) · [Design workflow](../DESIGN.md)
