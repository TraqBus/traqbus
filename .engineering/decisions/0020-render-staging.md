# ADR 0020 · Staging on Render's free plan

**Status** Direction agreed with the Head of Engineering on 2026-12-20 (Fly now asks for a card). Replaces Fly in ADR 0006 for staging only; the host for the pilot is still open.

## Decision

- The API and the three web apps run on Render from `render.yaml`, in Singapore next to a new Neon project there. Neon has no region in India.
- Each web app forwards `/v1` to the API, so pages and API share an address and no cross-site access is opened.
- Deploys are started by hand: migrations go first, as the database owner, from a trusted machine. Render only ever holds the limited runtime login.
- Made-up data only. The free server sleeps after 15 quiet minutes, so scheduled messages and the first request after a pause are late. Its size makes it useless for load tests.

## Consequences

The pilot needs an always-on server ($7 a month on Render when this was written) and a yes to keeping children's data in Singapore. The Fly files and deploy job stay, switched off, until the pilot host is chosen.
