# ADR 0005 · Identity provider

**Status** Approved by the Head of Engineering. Implements the open identity boundary from [ADR 0003](0003-tenant-onboarding.md).

## Decision

Use a **managed OIDC provider (Clerk)** for account authentication across Parent, Crew and Admin. Supabase Auth is the FOSS-leaning swappable alternative; the choice is isolated behind the `Authenticate` seam so it can change without touching handlers or the data model.

The backend binds an account to the validated `(issuer, subject)` and trusts the IdP only to authenticate the account. **School membership and role are always resolved from the database** (`school_members`, `revoked_at IS NULL`), never from token claims. The active school is supplied per request (`traqbus-school` header); V1 assumes one role per `(school, account)`.

Token validation (`apps/api/src/auth.ts`, via `jose`): pin `RS256`, verify issuer, signature (JWKS), and expiry; reject otherwise with 401. No automatic account merge by email or phone (ADR 0003). Clerk's default session token carries no `aud`, so audience is optional and `OIDC_AUTHORIZED_PARTIES` verifies the `azp` claim instead (Clerk's documented path) — configure one or the other. The client sends the acting role via a `traqbus-role` header (each app has a fixed role), so a multi-role account — a parent who is also crew — resolves to the correct `(school, account, role)` membership rather than an arbitrary pick.

A header-trusting `fixtureAuthenticate` runs only in dev/staging so clients and backend proceed against the frozen contract before Clerk keys are wired; `buildServer` refuses it under `NODE_ENV=production`.

## Consequences

Fast integration within the two-week window; the data model stays ours, so migration off Clerk is a seam swap. Open: a future `accounts` table mapping `(issuer, subject)` to an internal id for multi-issuer/school-SSO (a later ADR); multi-role accounts; and the one-role-per-school V1 assumption. Setup action (founder): create the Clerk app, set `OIDC_ISSUER`/`OIDC_JWKS_URI` in the staging environment, and EITHER add an `aud` claim via a Clerk JWT template (set `OIDC_AUDIENCE`) OR set `OIDC_AUTHORIZED_PARTIES` to the app origins (Clerk's default token has no `aud`, so one of these is required or every real token is rejected).

## Reference
[OpenID Connect Core — ClaimStability](https://openid.net/specs/openid-connect-core-1_0.html#ClaimStability) · [jose JWKS](https://github.com/panva/jose)
