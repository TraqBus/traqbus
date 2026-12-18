# Staging deployment

The `Tests` workflow runs typecheck, unit tests and PostgreSQL 18 integration tests before deploying from `main`. Dispatch it manually for the first deploy. Set the repository Actions variable `DEPLOY_STAGING=true` to deploy on later pushes to `main`. The deploy job uses the GitHub `staging` environment and serializes deployments.

## Provision once

1. Create the staging Fly app in the intended organization. In the GitHub `staging` environment, set the `FLY_APP` variable to its name and the `FLY_API_TOKEN` secret to an app-scoped Fly deploy token. Restrict environment deployments to `main`.
2. Use a staging-only Neon branch and database. Set the GitHub environment secret `STAGING_MIGRATION_DATABASE_URL` to a direct connection as the role that owns the schema and tables. Create a separate runtime login over TLS with `CREATE ROLE traqbus_runtime LOGIN PASSWORD '<generated password>'`. Supply the generated password through a secret-aware SQL client without saving or echoing it. Neon needs the unencrypted password as SQL input and hashes it on the server. Neon roles created through the Console or API are members of `neon_superuser` and have broader grants. Keep the runtime role out of that group and any owner role. Set Fly's `DATABASE_URL` secret to this login on the same branch, database and schema.
3. Bootstrap the schema with `npm run migrate` using the owner URL in `DATABASE_URL`. If this database already has manually applied migrations, verify the actual schema before baselining through the last migration already applied. For example, `npm run migrate -- --baseline --through=002_fix_received_at.sql` records 001 and 002 when both are verified. Then run `npm run migrate` normally. Apply the following grants as the owner, using the actual runtime role and schema.

   The grants live in `apps/api/runtime-grants.sql` (the integration tests run under the same file). Re-apply it after every migration that adds a table:

   ```sh
   psql "$STAGING_MIGRATION_DATABASE_URL" -v ON_ERROR_STOP=1 -f apps/api/runtime-grants.sql
   ```

   Connect with the runtime URL and check that the first two values are false and the last is true.

   ```sql
   SELECT pg_has_role(current_user, 'neon_superuser', 'MEMBER') AS elevated,
     has_schema_privilege(current_user, 'public', 'CREATE') AS can_create,
     has_table_privilege(current_user, 'public.schema_migrations', 'SELECT') AS can_read_ledger;
   ```

4. Set the Fly app's Clerk configuration via `OIDC_ISSUER`, `OIDC_JWKS_URI` and the intended token restriction, either `OIDC_AUDIENCE` or `OIDC_AUTHORIZED_PARTIES`. Also set `INVITE_CODE_KEY` as a Fly secret: at least 32 random characters (`openssl rand -base64 48`), kept out of the database and its backups (ADR 0014). Changing it invalidates every pending invite code. Parent codes need the signed-in phone to match the invited one (`INVITE_REQUIRE_PHONE`, on by default under production; `false` turns it off). The phone comes from a Clerk session token claim named by `CLERK_PHONE_CLAIM` (default `phone`), set in Clerk to `{{user.primary_phone_number}}` (ADR 0014). Without that claim no parent can claim a code. The image runs with production settings and OIDC.
5. Run `Tests` from the Actions tab on `main`. The deployment step probes `/healthz` and `/readyz` over HTTPS. Verify a real Clerk sign-in against a correctly provisioned staging membership when the client and fixture work lands.

## Failed deploy

The workflow builds and pushes the image before it applies migrations with the owner credential. Fly then checks the ledger using the runtime login before releasing that image. If the ledger check fails, compare the branch, database, search path and grants in both connections. Check the Actions and Fly release logs before retrying. A release failure can leave the database ahead of the currently serving image. Keep migrations compatible with that image, and include grants for new runtime-facing tables in the migration that introduces them.

[Neon SQL roles](https://neon.com/docs/manage/roles#manage-roles-with-sql) · [Fly app configuration](https://docs.fly.io/reference/configuration) · [Fly continuous deployment](https://docs.fly.io/launch/continuous-deployment-with-github-actions)

## Web sign-in (Clerk)

Build each web panel with `VITE_CLERK_PUBLISHABLE_KEY` set (Clerk dashboard, then API keys).
With a key, the panel requires sign-in and sends the Clerk session token as a Bearer token.
Without one (local dev), it uses fixture headers. The API needs `AUTH_MODE=oidc` with the
Clerk issuer and JWKS, and `authorizedParties` set to the panel origins. Each Clerk account must
be linked in `identities`; the staging seed does this through
`TRAQBUS_STAGING_CLERK_SUBJECTS` plus `TRAQBUS_STAGING_OIDC_ISSUER`. Real users join through
invitations (#134).

## Crew app sign-in (Clerk, native)

Build with `EXPO_PUBLIC_CLERK_PUBLISHABLE_KEY` set (an EAS environment variable, or `env` in
the eas.json profile; it is public, not a secret). A release build without it shows a config
notice; a dev build without it uses fixture headers. The app signs in with a one-time code to
a phone or email and signs up a new person the same way, so in the Clerk dashboard:

- Enable phone number (and or email) as an identifier with verification by code. Turn off
  password and anything else required at sign-up (a name, a username): the app collects only
  the code, and a sign-up that needs more is refused with "contact your school office".
- SMS: Clerk sends only to allowed countries (by default US and Canada). Add India (+91) in the
  SMS settings, and confirm SMS delivery to an Indian number before the pilot; check whether
  the plan needs upgrading for production SMS. Allow only +91: anyone can ask for a sign-up SMS,
  so turn on Clerk's bot and SMS-pumping protection as well (a new login gets nothing from
  the API without an invite code, but each SMS costs money).
- Session lifetime: shorten it for the crew app in Clerk (crew phones can be shared). Sign-out
  is offered only when no trip is running.
- Check the token from a phone before the pilot. The API (`apps/api/src/auth.ts`) rejects a token
  with no `azp` whenever `OIDC_AUTHORIZED_PARTIES` is set, and a native app has no web origin, so
  its token may carry none. If so, the HoE chooses: a Clerk JWT template that adds `aud`, with
  `OIDC_AUDIENCE` set and authorized parties unset (recommended: one rule for web and native),
  or accepting tokens without `azp` (what Clerk's own verifier does, but looser). The app
  already asks for the template when `EXPO_PUBLIC_CLERK_JWT_TEMPLATE` is set at build time.
