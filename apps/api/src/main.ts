import { pathToFileURL } from 'node:url';
import pg from 'pg';
import { createHttpServer } from './http-server.ts';
import { tripHttp } from './trips/http.ts';
import { postgresTrips } from './trips/postgres.ts';
import { pushTokenHttp } from './notifications/http.ts';
import { startDispatcher, type Notifier } from './notifications/outbox.ts';
import { startEvaluator } from './eta/evaluator.ts';
import { expoNotifier, logNotifier } from './notifications/expo.ts';
import { deviceIngestHttp, deviceStore } from './devices/ingest.ts';
import { fixtureAuthenticate, fixtureClaimant, fixtureIdentify, membershipsFor, oidcAuthenticate, oidcClaimant, oidcIdentify, type Authenticate, type Claimant, type Identify } from './auth.ts';
import { INVITATIONS_PATH, invitationHttp, invitationStore } from './invitations/invitations.ts';
import { MEMBERS_PATH, memberHttp, memberStore } from './members/members.ts';
import { respond } from './trips/http.ts';
import { routeHttp, routeStore } from './routes/routes.ts';
import { fleetHttp, fleetStore } from './devices/fleet.ts';
import { ATTENDANCE_PATH, attendanceHttp, attendanceStore } from './trips/attendance.ts';
import { rosterImport, rosterImportHttp } from './roster/import.ts';
import { INCIDENTS_PATH, incidentHttp, incidentStore } from './incidents/incidents.ts';
import { alertPreferencesHttp } from './notifications/preferences.ts';
import { EXCEPTIONS_PATH, tripExceptionHttp, tripExceptions } from './trips/exceptions.ts';
import { COMPLIANCE_PATH, complianceHttp } from './compliance/http.ts';
import { profileStore } from './compliance/profiles.ts';
import { reportStore } from './compliance/report.ts';
import { vahanProvider } from './compliance/vahan.ts';
import { officeGate } from './school/office.ts';
import { isOperations, operationsHttp } from './school/operations.ts';

const { Pool } = pg;

type Env = Record<string, string | undefined>;

function log(level: string, fields: Record<string, unknown>): void {
  // Structured, PII-free line. No tokens, no connection strings, no location.
  console.log(JSON.stringify({ level, ...fields }));
}

// Path words that are part of the API, not data. Any other segment (ids, codes) is logged as ':id',
// so a request log never carries a student, trip, user or device id.
const PATH_WORDS = new Set(['v1', 'trips', 'students', 'start', 'end', 'fixes', 'attendance', 'cancel', 'delay', 'reassign',
  'repeat', 'routes', 'assignments', 'vehicles', 'devices', 'revoke', 'positions', 'push-tokens', 'alert-preferences', 'roster',
  'import', 'incidents', 'acknowledge', 'resolve', 'invitations', 'claim', 'members', 'remove', 'restore', 'compliance',
  'settings', 'report', 'vahan', 'audit', 'export', 'me', 'school', 'staff', 'files', 'announcements',
  'complaints', 'duty', 'issues', 'live', 'transport', 'reports', 'route-changes', 'holidays', 'absences', 'history', 'services', 'office', 'campuses', 'crew', 'guardian', 'dispatcher']);
export const routeOf = (path: string) => path.split('/').map(p => (p === '' || PATH_WORDS.has(p) ? p : ':id')).join('/');

function num(env: Env, name: string, fallback: number): number {
  const raw = env[name];
  if (raw === undefined || raw === '') return fallback;
  const value = Number(raw);
  if (!Number.isFinite(value)) throw new Error(`${name} must be a number, got ${JSON.stringify(raw)}`);
  return value;
}

function flag(env: Env, name: string, fallback: boolean): boolean {
  const raw = env[name];
  if (raw === undefined || raw === '') return fallback;
  if (raw === 'true' || raw === '1') return true;
  if (raw === 'false' || raw === '0') return false;
  throw new Error(`${name} must be true or false, got ${JSON.stringify(raw)}`);
}

// Fail closed: AUTH_MODE must be set explicitly. An unset value never defaults to
// the header-trusting shim, so a misconfigured deploy refuses to start rather than
// silently trusting client headers.
function buildAuth(pool: pg.Pool, env: Env): { authenticate: Authenticate; identify: Identify; claimant: Claimant } {
  if (env.AUTH_MODE === 'oidc') {
    const { OIDC_ISSUER, OIDC_JWKS_URI, OIDC_AUDIENCE, OIDC_AUTHORIZED_PARTIES, CLERK_PHONE_CLAIM } = env;
    if (!OIDC_ISSUER || !OIDC_JWKS_URI) throw new Error('AUTH_MODE=oidc requires OIDC_ISSUER and OIDC_JWKS_URI');
    // Fail closed: without one of these, a token is accepted on signature+issuer alone.
    if (!OIDC_AUDIENCE && !OIDC_AUTHORIZED_PARTIES) throw new Error('AUTH_MODE=oidc requires OIDC_AUDIENCE or OIDC_AUTHORIZED_PARTIES');
    const config = {
      issuer: OIDC_ISSUER,
      jwksUri: OIDC_JWKS_URI,
      audience: OIDC_AUDIENCE || undefined,
      authorizedParties: OIDC_AUTHORIZED_PARTIES
        ? OIDC_AUTHORIZED_PARTIES.split(',').map(part => part.trim()).filter(Boolean)
        : undefined,
      phoneClaim: CLERK_PHONE_CLAIM || undefined,
    };
    return { authenticate: oidcAuthenticate(pool, config), identify: oidcIdentify(pool, config), claimant: oidcClaimant(pool, config) };
  }
  if (env.AUTH_MODE === 'fixture') {
    if (env.NODE_ENV === 'production') throw new Error('Refusing to start: AUTH_MODE=fixture is not allowed under NODE_ENV=production');
    return { authenticate: fixtureAuthenticate(pool), identify: fixtureIdentify(), claimant: fixtureClaimant() };
  }
  throw new Error("AUTH_MODE must be 'oidc' or 'fixture' (fixture is dev/staging only)");
}

export function buildServer(env: Env) {
  if (!env.DATABASE_URL) throw new Error('DATABASE_URL is required');
  const pool = new Pool({
    connectionString: env.DATABASE_URL,
    max: num(env, 'PG_POOL_MAX', 10),
    connectionTimeoutMillis: num(env, 'PG_CONNECT_TIMEOUT_MS', 3000),
    idleTimeoutMillis: num(env, 'PG_IDLE_TIMEOUT_MS', 10_000),
  });
  const store = postgresTrips(pool);
  const { authenticate: signedIn, identify, claimant } = buildAuth(pool, env);
  const authenticate = officeGate(signedIn);
  const reportError = (error: unknown) => log('error', { msg: 'unhandled', error: String(error) });
  const trips = tripHttp(store, authenticate, reportError);
  const attendance = attendanceHttp(attendanceStore(pool), authenticate, reportError);
  const roster = rosterImportHttp(rosterImport(pool), authenticate, reportError);
  // Devices authenticate with their own secret, so they are routed before user auth.
  const devices = deviceIngestHttp(deviceStore(pool), reportError);
  const pushTokens = pushTokenHttp(pool, authenticate, reportError);
  const routes = routeHttp(routeStore(pool), authenticate, reportError);
  const fleet = fleetHttp(fleetStore(pool), authenticate, reportError);
  const incidents = incidentHttp(incidentStore(pool), authenticate, reportError);
  const alertPreferences = alertPreferencesHttp(pool, authenticate, reportError);
  const exceptions = tripExceptionHttp(tripExceptions(pool), authenticate, reportError);
  const compliance = complianceHttp({ profiles: profileStore(pool), report: reportStore(pool), vahan: vahanProvider(env), pool }, authenticate, reportError);
  // Invite codes are stored as an HMAC keyed by this secret (ADR 0014). Fixture mode (never
  // production) has a fixed dev key so local runs need no setup.
  const codeKey = env.INVITE_CODE_KEY || (env.AUTH_MODE === 'fixture' ? 'fixture-only-invite-code-key-not-a-secret' : '');
  if (!codeKey) throw new Error('INVITE_CODE_KEY is required (at least 32 random characters)');
  // Parent claims need the verified phone to match the invited one (ADR 0014). Off by default outside
  // production so local flows without phone sign-in keep working.
  const requirePhone = flag(env, 'INVITE_REQUIRE_PHONE', env.NODE_ENV === 'production');
  const invitations = invitationHttp(invitationStore(pool, codeKey, { requirePhone }), authenticate, claimant, reportError);
  const operations = operationsHttp(pool, authenticate, reportError);
  const members = memberHttp(memberStore(pool), authenticate, reportError);

  const handler = async (request: Request): Promise<Response> => {
    const path = new URL(request.url).pathname;
    if (request.method === 'GET' && path === '/healthz') {
      return Response.json({ status: 'ok' });
    }
    if (request.method === 'GET' && path === '/readyz') {
      try {
        await pool.query('SELECT 1');
        // Pool use, for the saturation check (#74): waiting > 0 means requests queue for a connection.
        return Response.json({ status: 'ready', pool: { total: pool.totalCount, idle: pool.idleCount, waiting: pool.waitingCount } });
      } catch {
        return Response.json({ status: 'unready' }, { status: 503 });
      }
    }
    if (path.startsWith('/v1/devices/')) return devices(request);
    if (path === '/v1/push-tokens') return pushTokens(request);
    if (path === '/v1/alert-preferences') return alertPreferences(request);
    if (path === '/v1/routes' || path.startsWith('/v1/routes/')) return routes(request);
    if (path === '/v1/vehicles' || path.startsWith('/v1/vehicles/')) return fleet(request);
    if (ATTENDANCE_PATH.test(path)) return attendance(request);
    if (EXCEPTIONS_PATH.test(path)) return exceptions(request);
    if (path === '/v1/roster/import') return roster(request);
    if (INCIDENTS_PATH.test(path)) return incidents(request);
    if (INVITATIONS_PATH.test(path)) return invitations(request);
    if (MEMBERS_PATH.test(path)) return members(request);
    if (isOperations(path)) return operations(request);
    if (COMPLIANCE_PATH.test(path)) return compliance(request);
    // The signed-in user's schools and roles, so apps can pick the acting school without guessing.
    if (path === '/v1/me') {
      if (request.method !== 'GET') return respond(405, { error: 'Method not allowed' });
      try {
        const userId = await identify(request);
        if (!userId) return respond(401, { error: 'Sign-in required' });
        return respond(200, { memberships: await membershipsFor(pool, userId) });
      } catch (error) {
        reportError(error);
        return respond(500, { error: 'Unexpected error' });
      }
    }
    return trips(request);
  };

  // One line per request for p95 and error rate from the logs (#74). Probes are not logged.
  const logged = async (request: Request): Promise<Response> => {
    const started = performance.now();
    const path = new URL(request.url).pathname;
    let status = 500;
    try {
      const response = await handler(request);
      status = response.status;
      return response;
    } finally {
      if (path !== '/healthz' && path !== '/readyz') {
        log('info', { msg: 'request', method: request.method, route: routeOf(path), status, ms: Math.round(performance.now() - started) });
      }
    }
  };

  return { server: createHttpServer(logged, authenticate), pool };
}

export async function main(env: Env = process.env): Promise<void> {
  const { server, pool } = buildServer(env);
  // Fail fast if the runtime is a superuser — production must run under a non-owner role (ADR 0001).
  try {
    const { rows: [role] } = await pool.query<{ current_user: string; rolsuper: boolean }>(
      'SELECT current_user, (SELECT rolsuper FROM pg_roles WHERE rolname = current_user) AS rolsuper',
    );
    if (role?.rolsuper && env.NODE_ENV === 'production') {
      throw new Error('Refusing to start: runtime DB role is a superuser; use a non-owner role');
    }
    log('info', { msg: 'db role', role: role?.current_user, superuser: role?.rolsuper });
  } catch (error) {
    log('error', { msg: 'db role check failed', error: String(error) });
    throw error;
  }

  // Production builds send real pushes unless NOTIFIER=log; development logs unless NOTIFIER=expo.
  const notifier: Notifier = (env.NOTIFIER ?? (env.NODE_ENV === 'production' ? 'expo' : 'log')) === 'expo'
    ? expoNotifier({ accessToken: env.EXPO_ACCESS_TOKEN })
    : logNotifier(entry => log('info', entry));
  const stopDispatcher = startDispatcher(pool, notifier,
    // warn when a push was given up on, so the exhausted deliveries show up in log alerts (#136).
    result => log(result.failed ? 'warn' : 'info', { msg: 'checked' in result ? 'push receipts checked' : 'notifications dispatched', ...result }),
    error => log('error', { msg: 'notification dispatch failed', error: String(error) }));

  // Stop ETAs and bus-near alerts for active trips with a route (ADR 0010).
  const stopEvaluator = startEvaluator(pool,
    result => log('info', { msg: 'bus-near alerts enqueued', ...result }),
    error => log('error', { msg: 'eta evaluation failed', error: String(error) }));

  const port = num(env, 'PORT', 8080);
  server.listen(port, () => log('info', { msg: 'listening', port }));

  let closing = false;
  const shutdown = (signal: string) => {
    if (closing) return;
    closing = true;
    log('info', { msg: 'shutting down', signal });
    stopDispatcher();
    stopEvaluator();
    server.close(() => void pool.end().then(() => process.exit(0)));
    server.closeIdleConnections?.();
    // Last resort: drain budget exceeded. Still try to close the pool before exit.
    setTimeout(() => void pool.end().catch(() => {}).finally(() => process.exit(1)), 10_000).unref();
  };
  process.on('SIGTERM', () => shutdown('SIGTERM'));
  process.on('SIGINT', () => shutdown('SIGINT'));
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch(error => {
    log('error', { msg: 'startup failed', error: String(error) });
    process.exit(1);
  });
}
