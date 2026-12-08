import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { readdir, readFile } from 'node:fs/promises';
import pg from 'pg';

// Runs under the production grant file, as the trip-http test does.
export async function runtimeSchema(t) {
  const connectionString = process.env.TRAQBUS_TEST_DATABASE_URL;
  assert(connectionString, 'Set TRAQBUS_TEST_DATABASE_URL');
  const suffix = randomUUID().replaceAll('-', '').slice(0, 12);
  const schema = 'routes_' + suffix, role = 'routes_rt_' + suffix;
  const admin = new pg.Pool({ connectionString, max: 1 });
  const setup = await admin.connect();
  await setup.query(`CREATE SCHEMA ${schema}; SET search_path TO ${schema}; CREATE ROLE ${role} NOLOGIN; GRANT ${role} TO CURRENT_USER WITH SET TRUE`);
  const dir = new URL('../../apps/api/migrations/', import.meta.url);
  for (const f of (await readdir(dir)).filter(n => n.endsWith('.sql')).sort()) await setup.query(await readFile(new URL(f, dir), 'utf8'));
  await setup.query('CREATE TABLE IF NOT EXISTS schema_migrations (filename text PRIMARY KEY, applied_at timestamptz NOT NULL DEFAULT now())');
  const grants = await readFile(new URL('../../apps/api/runtime-grants.sql', import.meta.url), 'utf8');
  await setup.query(grants.replaceAll('traqbus_runtime', role).replaceAll('SCHEMA public', `SCHEMA ${schema}`));
  const pool = new pg.Pool({ connectionString, async onConnect(c) { await c.query(`SET search_path TO ${schema}; SET ROLE ${role}`); } });
  t.after(async () => {
    await pool.end();
    await setup.query(`DROP SCHEMA ${schema} CASCADE; DROP ROLE ${role}`);
    setup.release();
    await admin.end();
  });
  return { setup, pool };
}

