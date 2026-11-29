// Deploy-time migration runner with an applied-migrations ledger.
// Applies apps/api/migrations/*.sql in filename order, each in its own
// transaction, recording success in schema_migrations so a re-run is a no-op.
// --baseline marks existing files as applied without running them (for a DB
// where 001-003 were already applied by hand or by the test harness).
import { readFile, readdir } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';
import pg from 'pg';

export async function runMigrations({ connectionString, baseline = false, dir }) {
  const migrationsDir = dir ?? new URL('../apps/api/migrations/', import.meta.url);
  const client = new pg.Client({ connectionString });
  await client.connect();
  const applied = [];
  try {
    await client.query(
      'CREATE TABLE IF NOT EXISTS schema_migrations (filename text PRIMARY KEY, applied_at timestamptz NOT NULL DEFAULT now())',
    );
    const done = new Set((await client.query('SELECT filename FROM schema_migrations')).rows.map(r => r.filename));
    const files = (await readdir(migrationsDir)).filter(name => name.endsWith('.sql')).sort();
    for (const file of files) {
      if (done.has(file)) continue;
      if (baseline) {
        await client.query('INSERT INTO schema_migrations (filename) VALUES ($1) ON CONFLICT DO NOTHING', [file]);
        applied.push(file);
        continue;
      }
      const sql = await readFile(new URL(file, migrationsDir), 'utf8');
      try {
        await client.query('BEGIN');
        await client.query(sql);
        await client.query('INSERT INTO schema_migrations (filename) VALUES ($1)', [file]);
        await client.query('COMMIT');
        applied.push(file);
      } catch (error) {
        await client.query('ROLLBACK');
        throw new Error(`migration ${file} failed: ${error.message}`, { cause: error });
      }
    }
  } finally {
    await client.end();
  }
  return applied;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const connectionString = process.env.DATABASE_URL ?? process.env.TRAQBUS_TEST_DATABASE_URL;
  if (!connectionString) {
    console.error('DATABASE_URL is required');
    process.exit(1);
  }
  const baseline = process.argv.includes('--baseline');
  runMigrations({ connectionString, baseline })
    .then(applied => {
      console.log(applied.length ? `${baseline ? 'baselined' : 'applied'}: ${applied.join(', ')}` : 'migrations up to date');
      process.exit(0);
    })
    .catch(error => {
      console.error(String(error));
      process.exit(1);
    });
}
