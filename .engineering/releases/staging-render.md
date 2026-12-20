# Staging on Render

Why: ADR 0020. Secrets live in `~/traqbus-secrets.env` on the operator's machine, never in the repo, which is public.

1. **Neon:** a project in Singapore. As the owner: `DATABASE_URL=<owner url> npm run migrate`, then create the login `traqbus_runtime` and apply `apps/api/runtime-grants.sql` as in [staging.md](staging.md), steps 2 and 3.
2. **Render:** New, Blueprint, this repo. Fill in `DATABASE_URL` (runtime login), `OIDC_ISSUER` (the Clerk Frontend API URL), `OIDC_JWKS_URI` (the same plus `/.well-known/jwks.json`) and the Clerk publishable key.
3. If Render gives a service a different address because the name is taken, change it in `render.yaml` (the rewrites and `OIDC_AUTHORIZED_PARTIES`) and in both `eas.json` files.
4. **Check:** `/readyz` on the API, then `/v1/memberships` through each web address must answer 401, not a page.
5. **First office admin:** sign in once, link the login, then `scripts/office.mjs` ([office-accounts.md](office-accounts.md)).
6. **Phone apps:** `npx eas-cli build -p android --profile preview` in each app folder, with `EXPO_PUBLIC_CLERK_PUBLISHABLE_KEY` set in the EAS `preview` environment. The Firebase app file is already there as `GOOGLE_SERVICES_JSON`. The Firebase service account key is uploaded once with `npx eas-cli credentials`.

Every later release: migrate and re-apply the grants first, then deploy the API, then the web apps.
