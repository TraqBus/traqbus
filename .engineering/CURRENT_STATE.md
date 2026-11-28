# Current state

**Active milestone** Core-first greenfield Traqbus, with a two-week release target. Parent iOS and Android, Crew Android and Admin web are required. Crew iOS is a stretch. Five modules follow the core. Banasthali's separate Expo pilot informs requirements. DPS Jaipur is a potential field pilot independent of internal validation.

**Team and scale** Founder and one collaborator, supported by Codex and Claude. Forecast 100, 200 and 1,200 cumulative schools at months 3, 6 and 12. See [workload and test model](SCALE.md).

**Last verified** Main and the last fetched origin/main contain the first domain slice. On feat/postgres-trip-api, TypeScript and three domain tests passed and PostgreSQL 18 accepted the migration in single-user mode. This sandbox blocks listener sockets and GitHub DNS. The HTTP/PostgreSQL integration suite is configured for CI and remains unverified.

**Next action** Publish the feat/postgres-trip-api PR, run its PostgreSQL integration gate and build the first client views against the documented request contract. Keep fixture authentication scoped to tests. Begin Parent signing and Android Crew device setup in parallel.

- [Core release scope](releases/sellable-pilot.md) · [Deferred modules](FUTURE_MODULES.md) · [Design workflow](DESIGN.md)
- [Find feature code](FEATURE_INDEX.md) · [Decision index](decisions/README.md) · [Session startup checklist](RESUME.md)
- [Council ballots](COUNCIL.md) · [Engineering references](RESOURCES.md) · [Private GitHub workflow](releases/github-workflow.md)
- [Product direction](PRODUCT_DIRECTION.md) · [Blogs and streams](PUBLISHING.md)
- [Founder learning guide · diagrams, hand threat models, writing and streams](LEARN_AND_BUILD.md)
