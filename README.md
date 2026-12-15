# TraqBus

Greenfield school transport platform. The first engineering milestone connects core trip workflows across Parent, Crew and Admin.

- [Start here · founder and Claude handoff](.engineering/HANDOFF.md)
- [Current state and next action](.engineering/CURRENT_STATE.md)
- [Feature-to-code index](.engineering/FEATURE_INDEX.md) and [decision index](.engineering/decisions/README.md)

From this checkout, use Node 24 and run `npm ci`, `npm run typecheck` and `npm test`. The [handoff](.engineering/HANDOFF.md#run-it-yourself) includes the PostgreSQL integration setup. This repository currently contains a request handler and database adapter. The integration test is the runnable entry point for the trip slice.

## End-to-end test (Playwright)

`e2e/` drives one trip across the three web apps: the office publishes it in Admin, Crew starts it with a mocked position, Parent sees Live, Crew ends it, Parent sees it completed. The run creates a fresh database on a local PostgreSQL, applies the migrations, seeds the two-school fixture, boots the API with `AUTH_MODE=fixture` and starts the three Vite dev servers on free ports. It drops the database when it finishes.

```bash
docker start traqbus-it-pg   # or any PostgreSQL 18; set E2E_PG_URL (default postgres://postgres:ci@127.0.0.1:55441/postgres)
npm ci && (cd apps/admin && npm ci) && (cd apps/crew && npm ci) && (cd apps/parent && npm ci)
cd e2e && npm ci && npx playwright install chromium
npm run test:e2e
```

If Playwright's Chromium cannot run on your host (NixOS, for example), point it at a system Chrome with `E2E_CHROME_PATH=/run/current-system/sw/bin/google-chrome npm run test:e2e`, or use `E2E_BROWSER_CHANNEL=chrome` where Chrome is installed in its standard location.
