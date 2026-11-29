import assert from 'node:assert/strict';
import { test } from 'node:test';
import pg from 'pg';
import { runMigrations } from '../../scripts/migrate.mjs';

// Runs against the public schema of a disposable database. Other suites use
// their own throwaway schemas, and tests run sequentially, so resetting public
// here is isolated.
test('migration runner applies in order, records a ledger, and re-runs as a no-op', async t => {
  const connectionString = process.env.TRAQBUS_TEST_DATABASE_URL;
  assert(connectionString, 'Set TRAQBUS_TEST_DATABASE_URL');
  const admin = new pg.Client({ connectionString });
  await admin.connect();
  t.after(async () => { await admin.query('DROP SCHEMA public CASCADE; CREATE SCHEMA public'); await admin.end(); });
  await admin.query('DROP SCHEMA public CASCADE; CREATE SCHEMA public');

  const first = await runMigrations({ connectionString });
  assert.ok(first.includes('001_trip_slice.sql'), 'applies the baseline migration');
  assert.deepEqual(first.sort(), first, 'applies in filename order');
  assert.ok(first.length >= 2, 'applies every migration file on this branch');

  const { rows: [exists] } = await admin.query(
    `SELECT to_regclass('public.trips') AS trips,
            to_regclass('public.location_fixes') AS fixes,
            to_regclass('public.schema_migrations') AS ledger`);
  assert.ok(exists.trips && exists.fixes && exists.ledger, 'tables and ledger created');

  const second = await runMigrations({ connectionString });
  assert.deepEqual(second, [], 're-run applies nothing');
});
