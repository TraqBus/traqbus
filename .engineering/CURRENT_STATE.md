# Current state

**Active milestone** Core-first greenfield Traqbus, with a two-week release target. Parent iOS and Android, Crew Android and Admin web are required. Crew iOS is a stretch. Five modules follow the core. Banasthali's separate Expo pilot informs requirements. DPS Jaipur is a potential field pilot independent of internal validation.

**Team and scale** Founder and one collaborator, supported by Codex and Claude. Forecast 100, 200 and 1,200 cumulative schools at months 3, 6 and 12. See [workload and test model](SCALE.md).

**Last verified** The offline-close and revocation fixes are on feat/postgres-trip-api. Independent reviewers requested a test correction in round one and returned three conditional votes in round two. Local type checking, unit tests and migration smoke passed. See the [review record](reviews/0003-postgres-trip-api.md).

**Next action** Use the existing Neon demo database via its direct endpoint. The local suite reads the ignored .env.test.local file. The integration command now loads that file automatically. The founder reached the database through a pooled URL and hit an unexpected 500 during the restricted-role query. The harness now explicitly grants SET permission and rejects pooled Neon endpoints. The ignored local env now uses the direct URL with verified TLS. This session passed the pooled-host guard, then hit EAI_AGAIN before authentication. The full suite remains pending. Push the feature branch and verify its PostgreSQL 18 CI gate before merge. Then build the first client views against the documented request contract. Keep fixture authentication scoped to tests and start Parent signing and Crew device setup.

- [Core release scope](releases/sellable-pilot.md) · [Deferred modules](FUTURE_MODULES.md) · [Design workflow](DESIGN.md)
- [Find feature code](FEATURE_INDEX.md) · [Decision index](decisions/README.md) · [Session startup checklist](RESUME.md)
- [Council ballots](COUNCIL.md) · [Engineering references](RESOURCES.md) · [Private GitHub workflow](releases/github-workflow.md)
- [Product direction](PRODUCT_DIRECTION.md) · [Blogs and streams](PUBLISHING.md)
- [Founder learning guide · diagrams, hand threat models, writing and streams](LEARN_AND_BUILD.md)
- [Founder and Claude handoff · code tour, ORM rationale and local runs](HANDOFF.md)
