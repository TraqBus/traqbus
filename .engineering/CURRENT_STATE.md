# Current state

**Active milestone** Core-first greenfield Traqbus, with a two-week release target. Parent iOS and Android, Crew Android and Admin web are required. Crew iOS is a stretch. Five modules follow the core. Banasthali's separate Expo pilot informs requirements. DPS Jaipur is a potential field pilot independent of internal validation.

**Team and scale** Founder and one collaborator, supported by Codex and Claude. Forecast 100, 200 and 1,200 cumulative schools at months 3, 6 and 12. See [workload and test model](SCALE.md).

**Last verified** The nested TraqBus/traqbus checkout was found and its origin matches the private repo. The full council voted on the approved stack. Three trip domain tests pass locally. The first trip slice is on local branch feat/trip-domain. GitHub DNS and CLI authentication failed in this session. PostgreSQL, app and release gates remain unverified.

**Next action** Open a PR from feat/trip-domain once remote access and a base branch are verified. Then put the trip domain behind a typed API and PostgreSQL adapter, starting with the two-school integration case. Keep synthetic test identity isolated until the production provider is selected. Begin Parent signing and Android Crew device setup in parallel.

- [Core release scope](releases/sellable-pilot.md) · [Deferred modules](FUTURE_MODULES.md) · [Design workflow](DESIGN.md)
- [Find feature code](FEATURE_INDEX.md) · [Decision index](decisions/README.md) · [Session startup checklist](RESUME.md)
- [Council ballots](COUNCIL.md) · [Engineering references](RESOURCES.md) · [Private GitHub workflow](releases/github-workflow.md)
- [Product direction](PRODUCT_DIRECTION.md) · [Blogs and streams](PUBLISHING.md)
- [Founder learning guide · diagrams, hand threat models, writing and streams](LEARN_AND_BUILD.md)
