# TraqBus

Greenfield school transport platform. The first engineering milestone connects core trip workflows across Parent, Crew and Admin.

- [Start here · founder and Claude handoff](.engineering/HANDOFF.md)
- [Current state and next action](.engineering/CURRENT_STATE.md)
- [Feature-to-code index](.engineering/FEATURE_INDEX.md) and [decision index](.engineering/decisions/README.md)

From this checkout, use Node 24 and run `npm ci`, `npm run typecheck` and `npm test`. The [handoff](.engineering/HANDOFF.md#run-it-yourself) includes the PostgreSQL integration setup. This repository currently contains a request handler and database adapter. The integration test is the runnable entry point for the trip slice.
