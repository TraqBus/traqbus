import { createRemoteJWKSet, jwtVerify, type JWTPayload, type JWTVerifyGetKey } from 'jose';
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
  const { rows } = await pool.query<{ office_role: SchoolActor['office'] }>(
    `SELECT office_role FROM school_members
     WHERE school_id = $1 AND user_id = $2 AND role = $3 AND revoked_at IS NULL`,
    [schoolId, userId, role],
  );
  return rows[0] ? { userId, schoolId, role, ...(role === 'dispatcher' ? { office: rows[0].office_role } : {}) } : undefined;
}

// Map a verified (issuer, subject) to our internal user id and confirm membership in one
// query. An unmapped subject is unauthenticated, never auto-provisioned.
async function resolveIdentity(pool: Pool, issuer: string, subject: string, schoolId: string, role: SchoolActor['role']): Promise<SchoolActor | undefined> {
  const { rows } = await pool.query<{ user_id: string; office_role: SchoolActor['office'] }>(
    `SELECT i.user_id, m.office_role FROM identities i
     JOIN school_members m ON m.user_id = i.user_id
     WHERE i.issuer = $1 AND i.subject = $2 AND i.disabled_at IS NULL AND m.school_id = $3 AND m.role = $4 AND m.revoked_at IS NULL`,
    [issuer, subject, schoolId, role],
  );
  return rows[0] ? { userId: rows[0].user_id, schoolId, role, ...(role === 'dispatcher' ? { office: rows[0].office_role } : {}) } : undefined;
}

export type OidcConfig = {
  issuer: string;
  jwksUri: string;
  // Clerk's default session token carries no `aud`, so audience is optional; set
  // authorizedParties to verify the `azp` claim instead (Clerk's documented path).
  audience?: string;
  authorizedParties?: string[];
  // Session token claim with the login's phone, a Clerk custom claim (ADR 0014). Default 'phone'.
  phoneClaim?: string;
};

// Verify the bearer token and return its claims, or undefined. Shared by authenticate (school
// actor), identify (who is this, across schools) and the claimant.
function tokenVerifier(config: OidcConfig, jwks?: JWTVerifyGetKey) {
  const keys = jwks ?? createRemoteJWKSet(new URL(config.jwksUri));
  const parties = config.authorizedParties && new Set(config.authorizedParties);
  return async (token: string | undefined): Promise<(JWTPayload & { sub: string }) | undefined> => {
    if (!token) return undefined;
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
    return payload as JWTPayload & { sub: string }; // jwtVerify already pinned payload.iss to config.issuer
  };
}

function subjectVerifier(config: OidcConfig, jwks?: JWTVerifyGetKey) {
  const verify = tokenVerifier(config, jwks);
  return async (token: string | undefined) => (await verify(token))?.sub;
}

// Production identity: validate the OIDC token (issuer, RS256 signature, expiry,
// and audience or azp), map the validated subject to our own user id, the active
// school and role from headers. Membership is confirmed against the database.
export function oidcAuthenticate(pool: Pool, config: OidcConfig, jwks?: JWTVerifyGetKey): Authenticate {
  const verify = subjectVerifier(config, jwks);
  return async request => {
    const schoolId = request.headers.get('traqbus-school');
    const acting = role(request.headers.get('traqbus-role'));
    if (!schoolId || !acting) return undefined;
    const subject = await verify(bearer(request));
    return subject ? resolveIdentity(pool, config.issuer, subject, schoolId, acting) : undefined;
  };
}

// Who is calling, independent of school: our internal user id, or undefined.
export type Identify = (request: Request) => Promise<string | undefined>;

export function oidcIdentify(pool: Pool, config: OidcConfig, jwks?: JWTVerifyGetKey): Identify {
  const verify = subjectVerifier(config, jwks);
  return async request => {
    const subject = await verify(bearer(request));
    if (!subject) return undefined;
    const { rows } = await pool.query<{ user_id: string }>(
      'SELECT user_id FROM identities WHERE issuer = $1 AND subject = $2 AND disabled_at IS NULL',
      [config.issuer, subject],
    );
    return rows[0]?.user_id;
  };
}

// A verified login that may not be a Traqbus user yet: only claiming an invitation uses this
// (ADR 0014). userId is set when the login is already mapped (and not disabled); disabled says the
// login exists but was detached, which an invitation must not undo. phone is the phone the identity
// provider verified for this login, as it sent it (not normalised), if any.
export type Login = { issuer: string; subject: string; userId?: string; disabled?: boolean; phone?: string };
export type Claimant = (request: Request) => Promise<Login | undefined>;

export function oidcClaimant(pool: Pool, config: OidcConfig, jwks?: JWTVerifyGetKey): Claimant {
  const verify = tokenVerifier(config, jwks);
  return async request => {
    const payload = await verify(bearer(request));
    if (!payload) return undefined;
    const subject = payload.sub;
    const phone = payload[config.phoneClaim || 'phone'];
    const { rows } = await pool.query<{ user_id: string; disabled: boolean }>(
      'SELECT user_id, disabled_at IS NOT NULL AS disabled FROM identities WHERE issuer = $1 AND subject = $2',
      [config.issuer, subject],
    );
    return { issuer: config.issuer, subject, userId: rows[0]?.user_id, disabled: rows[0]?.disabled,
      ...(typeof phone === 'string' && phone ? { phone } : {}) };
  };
}

// Dev/staging only: the x-test-user header is both the login and the user id; x-test-phone stands
// in for the verified phone.
export function fixtureClaimant(): Claimant {
  return async request => {
    const user = request.headers.get('x-test-user');
    const phone = request.headers.get('x-test-phone');
    return user ? { issuer: 'fixture', subject: user, userId: user, ...(phone ? { phone } : {}) } : undefined;
  };
}

// Dev/staging only, same rules as fixtureAuthenticate.
export function fixtureIdentify(): Identify {
  return async request => request.headers.get('x-test-user') || undefined;
}

// Active memberships for a user: the schools and roles the apps let them choose from.
export async function membershipsFor(pool: Pool, userId: string): Promise<{ schoolId: string; role: SchoolActor['role']; schoolName: string | null }[]> {
  const { rows } = await pool.query<{ school_id: string; role: SchoolActor['role']; name: string | null }>(
    'SELECT m.school_id, m.role, s.name FROM school_members m JOIN schools s ON s.id = m.school_id WHERE m.user_id = $1 AND m.revoked_at IS NULL ORDER BY m.school_id COLLATE "C", m.role',
    [userId],
  );
  return rows.map(r => ({ schoolId: r.school_id, role: r.role, schoolName: r.name }));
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
