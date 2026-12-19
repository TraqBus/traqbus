import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { pathToFileURL } from 'node:url';
import pg from 'pg';
import { runMigrations } from '../../scripts/migrate.mjs';

// Each test resets the public schema of the disposable database. Other suites use
// their own throwaway schemas and tests run sequentially, so this is isolated.
async function freshDb(t) {
  const connectionString = process.env.TRAQBUS_TEST_DATABASE_URL;
  assert(connectionString, 'Set TRAQBUS_TEST_DATABASE_URL');
  const admin = new pg.Client({ connectionString });
  await admin.connect();
  t.after(async () => { await admin.query('DROP SCHEMA public CASCADE; CREATE SCHEMA public'); await admin.end(); });
  await admin.query('DROP SCHEMA public CASCADE; CREATE SCHEMA public');
  return { connectionString, admin };
}

async function tempMigrations(t, files) {
  const dir = await mkdtemp(join(tmpdir(), 'mig-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  for (const [name, sql] of Object.entries(files)) await writeFile(join(dir, name), sql);
  return pathToFileURL(dir + '/');
}

test('applies real migrations with a ledger and re-runs as a no-op', async t => {
  const { connectionString, admin } = await freshDb(t);
  const first = await runMigrations({ connectionString });
  assert.equal(first[0], '001_trip_slice.sql', 'baseline applied first');
  assert.ok(first.length >= 2, 'applies every migration file on this branch');
  const { rows: [exists] } = await admin.query(
    "SELECT to_regclass('public.trips') AS trips, to_regclass('public.schema_migrations') AS ledger");
  assert.ok(exists.trips && exists.ledger, 'tables and ledger created');
  assert.deepEqual(await runMigrations({ connectionString }), [], 're-run applies nothing');
});

test('applies out-of-order filenames in sorted order', async t => {
  const { connectionString } = await freshDb(t);
  const dir = await tempMigrations(t, { '002_b.sql': 'CREATE TABLE b (id int);', '001_a.sql': 'CREATE TABLE a (id int);' });
  assert.deepEqual(await runMigrations({ connectionString, dir }), ['001_a.sql', '002_b.sql'], 'filename order, not readdir order');
});

test('--check verifies the applied ledger under a read-only runtime role', async t => {
  const { connectionString, admin } = await freshDb(t);
  await runMigrations({ connectionString });
  const role = 'migration_check_' + randomUUID().replaceAll('-', '');
  await admin.query(`CREATE ROLE ${role} NOLOGIN; GRANT ${role} TO CURRENT_USER WITH SET TRUE;
    GRANT USAGE ON SCHEMA public TO ${role};
    GRANT SELECT ON schema_migrations TO ${role}`);
  const runtimeUrl = new URL(connectionString);
  runtimeUrl.searchParams.set('options', `-c role=${role}`);
  t.after(async () => {
    const cleanup = new pg.Client({ connectionString });
    await cleanup.connect();
    try {
      await cleanup.query(`DROP OWNED BY ${role}; DROP ROLE ${role}`);
    } finally {
      await cleanup.end();
    }
  });

  assert.deepEqual(await runMigrations({ connectionString: runtimeUrl.toString(), check: true }), []);
  const dir = await tempMigrations(t, { '999_pending.sql': 'CREATE TABLE pending (id int);' });
  await assert.rejects(
    runMigrations({ connectionString: runtimeUrl.toString(), dir, check: true }),
    /Pending migrations: 999_pending\.sql/,
  );
});

test('a failing migration rolls back and records nothing', async t => {
  const { connectionString, admin } = await freshDb(t);
  const dir = await tempMigrations(t, { '001_bad.sql': 'CREATE TABLE ok (id int); CREATE TABLE bad (' });
  await assert.rejects(runMigrations({ connectionString, dir }), /001_bad\.sql failed/);
  const { rows: [exists] } = await admin.query("SELECT to_regclass('public.ok') AS ok, to_regclass('public.schema_migrations') AS ledger");
  assert.equal(exists.ok, null, 'partial DDL rolled back');
  if (exists.ledger) {
    assert.equal((await admin.query('SELECT count(*) AS c FROM schema_migrations')).rows[0].c, '0', 'no ledger row for a failed migration');
  }
});

test('--baseline marks an already-applied migration without re-running it, bounded by --through', async t => {
  const { connectionString, admin } = await freshDb(t);
  // Simulate 001 applied by hand: tables exist, ledger empty.
  await admin.query(await readFile(new URL('../../apps/api/migrations/001_trip_slice.sql', import.meta.url), 'utf8'));
  const baselined = await runMigrations({ connectionString, baseline: true, through: '001_trip_slice.sql' });
  assert.deepEqual(baselined, ['001_trip_slice.sql'], 'marks only the file through the bound');
  // A normal run now applies the later migration onto the existing schema.
  assert.deepEqual(await runMigrations({ connectionString }), ['002_fix_received_at.sql', '003_device_ingestion.sql', '004_identities.sql', '005_notifications.sql', '006_routes.sql', '007_route_archive.sql', '008_bus_near.sql', '009_alert_preferences.sql', '010_device_telemetry.sql', '011_device_activation.sql', '012_attendance.sql', '013_roster_import.sql', '014_guardian_language.sql', '015_panic_incidents.sql', '016_invitations.sql', '017_limits_retention.sql', '018_vehicle_compliance.sql', '019_trip_audit_log.sql', '020_trip_exceptions.sql', '021_trip_times_repeat.sql', '022_remove_access.sql', '023_push_receipts.sql', '024_student_names.sql', '025_trip_reasons_silent.sql', '026_alert_off.sql', '028_audit_gaps.sql', '029_school_operations.sql', '030_must_haves.sql'], 'applies later migrations onto the baseline');
  await assert.rejects(runMigrations({ connectionString, baseline: true }), /requires --through/);
});
