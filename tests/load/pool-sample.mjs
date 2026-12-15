// Sample database connection use while k6 runs, for the "pool below saturation" criterion.
// Counts the API's server-side connections by state once a second and prints the peak.
// The API's own pool size is PG_POOL_MAX (default 10) per instance: if "active" sits at that
// ceiling for most samples, requests are queueing for a connection and the pool is saturated.
//
//   LOAD_DATABASE_URL=postgres://... PG_POOL_MAX=10 SECONDS=330 node tests/load/pool-sample.mjs
//
// Run it with a role that can see the API's sessions (the owner or pg_monitor).
import pg from 'pg';

const url = process.env.LOAD_DATABASE_URL;
if (!url) throw new Error('Set LOAD_DATABASE_URL');
const seconds = Number(process.env.SECONDS ?? 60);
const poolMax = Number(process.env.PG_POOL_MAX ?? 10); // the API instance pool size; one instance assumed
const client = new pg.Client({ connectionString: url });
await client.connect();
const peak = { active: 0, idle: 0, waitingOnLock: 0 };
let samples = 0, atCeiling = 0;
const deadline = Date.now() + seconds * 1000;
while (Date.now() < deadline) {
  const { rows: [row] } = await client.query(
    `SELECT count(*) FILTER (WHERE state = 'active')::int AS active,
            count(*) FILTER (WHERE state LIKE 'idle%')::int AS idle,
            count(*) FILTER (WHERE wait_event_type = 'Lock')::int AS "waitingOnLock"
     FROM pg_stat_activity WHERE datname = current_database() AND pid <> pg_backend_pid()`);
  samples++;
  for (const key of Object.keys(peak)) peak[key] = Math.max(peak[key], row[key]);
  if (row.active >= poolMax) atCeiling++;
  await new Promise(resolve => setTimeout(resolve, 1000));
}
await client.end();
console.log(`samples=${samples} peak active=${peak.active} idle=${peak.idle} waitingOnLock=${peak.waitingOnLock} samplesAtPoolMax=${atCeiling}/${samples} (PG_POOL_MAX=${poolMax})`);
