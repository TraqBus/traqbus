import { createRemoteJWKSet, jwtVerify, type JWTVerifyGetKey } from 'jose';
import type { Pool } from 'pg';
import type { SchoolActor } from './trips/trip.ts';

// The identity boundary. A token (or, in dev, a trusted header) authenticates an
// account; the backend always resolves the school role from the database, never
// from the token's claims (ADR 0003, ADR 0005). authenticate() is the only seam
// the HTTP handler trusts for actor + tenant.
export type Authenticate = (request: Request) => Promise<SchoolActor | undefined>;

const ROLES = new Set<SchoolActor['role']>(['dispatcher', 'crew', 'guardian']);
type Identity = { userId: string; schoolId: string; role: SchoolActor['role'] };

function role(value: string | null): SchoolActor['role'] | undefined {
  return value && ROLES.has(value as SchoolActor['role']) ? (value as SchoolActor['role']) : undefined;
}

function bearer(request: Request): string | undefined {
  const header = request.headers.get('authorization');
  return header ? /^Bearer (.+)$/.exec(header)?.[1] : undefined;
}

// Resolve the exact (school, account, role) membership. The client names the role
// it is acting as (each app has a fixed role), so a multi-role account — a parent
// who is also crew — resolves to the right actor rather than an arbitrary pick.
async function resolveActor(pool: Pool, { userId, schoolId, role }: Identity): Promise<SchoolActor | undefined> {
  const { rows } = await pool.query(
    `SELECT 1 FROM school_members
     WHERE school_id = $1 AND user_id = $2 AND role = $3 AND revoked_at IS NULL`,
    [schoolId, userId, role],
  );
  return rows[0] ? { userId, schoolId, role } : undefined;
}

export type OidcConfig = {
  issuer: string;
  jwksUri: string;
  // Clerk's default session token carries no `aud`, so audience is optional; set
  // authorizedParties to verify the `azp` claim instead (Clerk's documented path).
  audience?: string;
  authorizedParties?: string[];
};

// Production identity: validate the OIDC token (issuer, RS256 signature, expiry,
// and audience or azp), take the account from the validated subject, the active
// school and role from headers. Membership is confirmed against the database.
export function oidcAuthenticate(pool: Pool, config: OidcConfig, jwks?: JWTVerifyGetKey): Authenticate {
  const keys = jwks ?? createRemoteJWKSet(new URL(config.jwksUri));
  const parties = config.authorizedParties && new Set(config.authorizedParties);
  return async request => {
    const token = bearer(request);
    const schoolId = request.headers.get('traqbus-school');
    const acting = role(request.headers.get('traqbus-role'));
    if (!token || !schoolId || !acting) return undefined;
    let payload;
    try {
      ({ payload } = await jwtVerify(token, keys, {
        algorithms: ['RS256'],
        issuer: config.issuer,
        ...(config.audience ? { audience: config.audience } : {}),
      }));
    } catch {
      return undefined;
    }
    if (parties && !(typeof payload.azp === 'string' && parties.has(payload.azp))) return undefined;
    if (typeof payload.sub !== 'string' || payload.sub.length === 0) return undefined;
    return resolveActor(pool, { userId: payload.sub, schoolId, role: acting });
  };
}

// Dev/staging only. Trusts request headers for identity so client and backend
// work against the frozen contract before the IdP is wired. NEVER in production:
// buildServer only selects this mode when AUTH_MODE=fixture and NODE_ENV!=production.
export function fixtureAuthenticate(pool: Pool): Authenticate {
  return async request => {
    const userId = request.headers.get('x-test-user');
    const schoolId = request.headers.get('x-test-school');
    const acting = role(request.headers.get('x-test-role'));
    if (!userId || !schoolId || !acting) return undefined;
    return resolveActor(pool, { userId, schoolId, role: acting });
  };
}
