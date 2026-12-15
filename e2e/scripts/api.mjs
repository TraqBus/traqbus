// Boots the API for the E2E run against a database of its own.
// Creates a fresh database on the local Postgres, applies the migrations with
// scripts/migrate.mjs, seeds the two-school fixture with scripts/seed-staging.mjs,
// then runs the API in fixture auth mode. On SIGTERM or SIGINT it stops the API
// and drops the database, so every run starts clean.
import { spawn, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import pg from 'pg';

const root = fileURLToPath(new URL('../../', import.meta.url));
const adminUrl = process.env.E2E_PG_URL ?? 'postgres://postgres:ci@127.0.0.1:55441/postgres';
const port = process.env.E2E_API_PORT;
if (!port) throw new Error('E2E_API_PORT is required (playwright.config.ts sets it)');

const dbName = `traqbus_e2e_${process.pid}_${Date.now()}`;
const dbUrl = new URL(adminUrl);
dbUrl.pathname = '/' + dbName;
const databaseUrl = dbUrl.toString();

async function admin(sql) {
  const client = new pg.Client({ connectionString: adminUrl });
  await client.connect();
  try { await client.query(sql); } finally { await client.end(); }
}

function runScript(script, env) {
  const result = spawnSync(process.execPath, [script], { cwd: root, env: { ...process.env, ...env }, stdio: 'inherit' });
  if (result.status !== 0) throw new Error(`${script} failed`);
}

let api;
let stopping = false;
async function stop(code) {
  if (stopping) return;
  stopping = true;
  if (api && api.exitCode === null) {
    api.kill('SIGTERM');
    await new Promise(resolve => { api.once('exit', resolve); setTimeout(resolve, 5000).unref(); });
  }
  await admin(`DROP DATABASE IF EXISTS "${dbName}" WITH (FORCE)`).catch(error => console.error('drop failed:', String(error)));
  process.exit(code);
}
process.on('SIGTERM', () => void stop(0));
process.on('SIGINT', () => void stop(0));

await admin(`CREATE DATABASE "${dbName}"`);
try {
  runScript('scripts/migrate.mjs', { DATABASE_URL: databaseUrl });
  runScript('scripts/seed-staging.mjs', { TRAQBUS_STAGING_SEED_DATABASE_URL: databaseUrl });
} catch (error) {
  console.error(String(error));
  await stop(1);
}

api = spawn(process.execPath, ['apps/api/src/main.ts'], {
  cwd: root,
  env: { ...process.env, AUTH_MODE: 'fixture', NODE_ENV: 'development', DATABASE_URL: databaseUrl, PORT: port },
  stdio: 'inherit',
});
api.on('exit', code => { if (!stopping) void stop(code ?? 1); });
