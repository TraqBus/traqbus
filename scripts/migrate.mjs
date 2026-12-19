// Deploy-time migration runner with an applied-migrations ledger.
// Applies apps/api/migrations/*.sql in filename order, each in its own
// transaction, recording success in schema_migrations so a re-run is a no-op.
// An advisory lock makes concurrent runs safe. --baseline marks files already
// applied by hand up to --through <file> (required), without running them, so it
// cannot silently swallow a brand-new migration.
import { readFile, readdir } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';
import pg from 'pg';

const LOCK_KEY = 4299210; // arbitrary constant for pg_advisory_lock

export async function runMigrations({ connectionString, baseline = false, through, dir, check = false }) {
  if (baseline && !through) throw new Error('--baseline requires --through <file> to bound what is marked applied');
  if (baseline && check) throw new Error('--check and --baseline are mutually exclusive');
  const migrationsDir = dir ?? new URL('../apps/api/migrations/', import.meta.url);
  const client = new pg.Client({ connectionString });
  await client.connect();
  const applied = [];
  try {
    const files = (await readdir(migrationsDir)).filter(name => name.endsWith('.sql')).sort();
    if (check) {
      const done = new Set((await client.query('SELECT filename FROM schema_migrations')).rows.map(r => r.filename));
      const pending = files.filter(file => !done.has(file));
      if (pending.length) throw new Error(`Pending migrations: ${pending.join(', ')}`);
      return applied;
    }
    await client.query('SELECT pg_advisory_lock($1)', [LOCK_KEY]);
    await client.query(
      'CREATE TABLE IF NOT EXISTS schema_migrations (filename text PRIMARY KEY, applied_at timestamptz NOT NULL DEFAULT now())',
    );
    const done = new Set((await client.query('SELECT filename FROM schema_migrations')).rows.map(r => r.filename));
    for (const file of files) {
      if (done.has(file)) continue;
      if (baseline) {
        if (file > through) break; // only mark files up to the bound as already applied
        await client.query('INSERT INTO schema_migrations (filename) VALUES ($1) ON CONFLICT DO NOTHING', [file]);
        applied.push(file);
        continue;
      }
      const sql = await readFile(new URL(file, migrationsDir), 'utf8');
      try {
        await client.query("BEGIN; SET LOCAL lock_timeout = '10s'"); // wait briefly for a busy table, never stall the API behind us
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
  const check = process.argv.includes('--check');
  const through = process.argv.find(arg => arg.startsWith('--through='))?.slice('--through='.length);
  runMigrations({ connectionString, baseline, through, check })
    .then(applied => {
      console.log(applied.length ? `${baseline ? 'baselined' : 'applied'}: ${applied.join(', ')}` : 'migrations up to date');
      process.exit(0);
    })
    .catch(error => {
      console.error(String(error));
      process.exit(1);
    });
}
