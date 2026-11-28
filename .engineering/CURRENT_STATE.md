# Current state

**Active milestone** Core-first greenfield Traqbus, with a two-week release target. Parent iOS and Android, Crew Android and Admin web are required. Crew iOS is a stretch. Five modules follow the core. Banasthali's separate Expo pilot informs requirements. DPS Jaipur is a potential field pilot independent of internal validation.

**Team and scale** Founder and one collaborator, supported by Codex and Claude. Forecast 100, 200 and 1,200 cumulative schools at months 3, 6 and 12. See [workload and test model](SCALE.md).

**Last verified** The founder reported a green full HTTP/PostgreSQL integration run against the direct Neon demo database. Local type checking, three unit tests and PostgreSQL migration smoke passed earlier. GitHub CI for the latest branch remains unverified from this session.

**Next action** Push feat/postgres-trip-api to update the PR and verify the PostgreSQL 18 CI gate before merge. Next increment: host the handler behind a verified identity boundary and wire one dated trip across Admin, Crew and Parent. Continue device and signing setup in parallel.

- [Core release scope](releases/sellable-pilot.md) · [Deferred modules](FUTURE_MODULES.md) · [Design workflow](DESIGN.md)
- [Find feature code](FEATURE_INDEX.md) · [Decision index](decisions/README.md) · [Session startup checklist](RESUME.md)
- [Council ballots](COUNCIL.md) · [Engineering references](RESOURCES.md) · [Private GitHub workflow](releases/github-workflow.md)
- [Product direction](PRODUCT_DIRECTION.md) · [Blogs and streams](PUBLISHING.md)
- [Founder learning guide · diagrams, hand threat models, writing and streams](LEARN_AND_BUILD.md)
- [Founder and Claude handoff · code tour, ORM rationale and local runs](HANDOFF.md)
