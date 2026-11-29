import { pathToFileURL } from 'node:url';
import pg from 'pg';
import { createHttpServer } from './http-server.ts';
import { tripHttp } from './trips/http.ts';
import { postgresTrips } from './trips/postgres.ts';
import { fixtureAuthenticate, oidcAuthenticate, type Authenticate } from './auth.ts';

const { Pool } = pg;

type Env = Record<string, string | undefined>;

function log(level: string, fields: Record<string, unknown>): void {
  // Structured, PII-free line. No tokens, no connection strings, no location.
  console.log(JSON.stringify({ level, ...fields }));
}

function buildAuthenticate(pool: pg.Pool, env: Env): Authenticate {
  if (env.AUTH_MODE === 'oidc') {
    const { OIDC_ISSUER, OIDC_AUDIENCE, OIDC_JWKS_URI } = env;
    if (!OIDC_ISSUER || !OIDC_AUDIENCE || !OIDC_JWKS_URI) {
      throw new Error('AUTH_MODE=oidc requires OIDC_ISSUER, OIDC_AUDIENCE and OIDC_JWKS_URI');
    }
    return oidcAuthenticate(pool, { issuer: OIDC_ISSUER, audience: OIDC_AUDIENCE, jwksUri: OIDC_JWKS_URI });
  }
  // The header-trusting shim must never run in production.
  if (env.NODE_ENV === 'production') {
    throw new Error('Refusing to start: AUTH_MODE=fixture is not allowed under NODE_ENV=production');
  }
  return fixtureAuthenticate(pool);
}

export function buildServer(env: Env) {
  if (!env.DATABASE_URL) throw new Error('DATABASE_URL is required');
  const pool = new Pool({
    connectionString: env.DATABASE_URL,
    max: Number(env.PG_POOL_MAX ?? 10),
    connectionTimeoutMillis: Number(env.PG_CONNECT_TIMEOUT_MS ?? 3000),
    idleTimeoutMillis: Number(env.PG_IDLE_TIMEOUT_MS ?? 10_000),
  });
  const store = postgresTrips(pool);
  const authenticate = buildAuthenticate(pool, env);
  const trips = tripHttp(store, authenticate, error => log('error', { msg: 'unhandled', error: String(error) }));

  const handler = async (request: Request): Promise<Response> => {
    const path = new URL(request.url).pathname;
    if (request.method === 'GET' && path === '/healthz') {
      return Response.json({ status: 'ok' });
    }
    if (request.method === 'GET' && path === '/readyz') {
      try {
        await pool.query('SELECT 1');
        return Response.json({ status: 'ready' });
      } catch {
        return Response.json({ status: 'unready' }, { status: 503 });
      }
    }
    return trips(request);
  };

  return { server: createHttpServer(handler), pool };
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

  const port = Number(env.PORT ?? 8080);
  server.listen(port, () => log('info', { msg: 'listening', port }));

  let closing = false;
  const shutdown = (signal: string) => {
    if (closing) return;
    closing = true;
    log('info', { msg: 'shutting down', signal });
    server.close(() => void pool.end().then(() => process.exit(0)));
    setTimeout(() => process.exit(1), 10_000).unref();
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
