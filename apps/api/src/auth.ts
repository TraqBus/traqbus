import { createRemoteJWKSet, jwtVerify, type JWTVerifyGetKey } from 'jose';
import type { Pool } from 'pg';
import type { SchoolActor } from './trips/trip.ts';

// The identity boundary. A token (or, in dev, a trusted header) authenticates an
// account; the backend always resolves the school role from the database, never
// from the token's claims (ADR 0003, ADR 0005). authenticate() is the only seam
// the HTTP handler trusts for actor + tenant.
export type Authenticate = (request: Request) => Promise<SchoolActor | undefined>;

type Identity = { userId: string; schoolId: string };

function bearer(request: Request): string | undefined {
  const header = request.headers.get('authorization');
  if (!header) return undefined;
  const match = /^Bearer (.+)$/.exec(header);
  return match?.[1];
}

// Resolve the active-school membership role from the database. One role per
// (school, account) in V1; a multi-role account is out of pilot scope (ADR 0005).
async function resolveActor(pool: Pool, { userId, schoolId }: Identity): Promise<SchoolActor | undefined> {
  const { rows } = await pool.query<{ role: SchoolActor['role'] }>(
    `SELECT role FROM school_members
     WHERE school_id = $1 AND user_id = $2 AND revoked_at IS NULL
     ORDER BY role LIMIT 1`,
    [schoolId, userId],
  );
  if (!rows[0]) return undefined;
  return { userId, schoolId, role: rows[0].role };
}

export type OidcConfig = { issuer: string; audience: string; jwksUri: string };

// Production identity: validate the OIDC token (issuer, audience, signature,
// expiry), take the account from the validated subject, and the active school
// from the traqbus-school header. Membership/role come from the database.
export function oidcAuthenticate(pool: Pool, config: OidcConfig, jwks?: JWTVerifyGetKey): Authenticate {
  const keys = jwks ?? createRemoteJWKSet(new URL(config.jwksUri));
  return async request => {
    const token = bearer(request);
    const schoolId = request.headers.get('traqbus-school');
    if (!token || !schoolId) return undefined;
    let subject: unknown;
    try {
      const { payload } = await jwtVerify(token, keys, { issuer: config.issuer, audience: config.audience });
      subject = payload.sub;
    } catch {
      return undefined;
    }
    if (typeof subject !== 'string' || subject.length === 0) return undefined;
    return resolveActor(pool, { userId: subject, schoolId });
  };
}

// Dev/staging only. Trusts request headers for identity so client and backend
// work against the frozen contract before the IdP is wired. NEVER in production:
// buildServer refuses to start this mode under NODE_ENV=production.
export function fixtureAuthenticate(pool: Pool): Authenticate {
  return async request => {
    const userId = request.headers.get('x-test-user');
    const schoolId = request.headers.get('x-test-school');
    if (!userId || !schoolId) return undefined;
    return resolveActor(pool, { userId, schoolId });
  };
}
