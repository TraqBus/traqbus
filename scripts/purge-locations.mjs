// Location retention purge (#107, .engineering/releases/retention.md). Deletes phone fixes and
// device positions received more than LOCATION_RETENTION_DAYS ago (default 90), in batches, and
// never those linked to an open panic incident. Also drops expired abuse-limit counters.
// Runs once a day as the schema owner: the API's runtime role cannot delete location data.
//   DATABASE_URL=<owner url> node scripts/purge-locations.mjs
import { pathToFileURL } from 'node:url';
import pg from 'pg';

export const DEFAULT_RETENTION_DAYS = 90;

// Each target: a table, and the rows that must stay even when old.
const targets = [
  {
    table: 'location_fixes',
    // A trip still running may still be ended, which counts its fixes; a trip with an open panic
    // is evidence until the incident is resolved.
    keep: `EXISTS (SELECT 1 FROM trips t WHERE t.school_id = f.school_id AND t.id = f.trip_id AND t.status = 'active')
           OR EXISTS (SELECT 1 FROM panic_incidents i WHERE i.school_id = f.school_id AND i.trip_id = f.trip_id AND i.resolved_at IS NULL)`,
  },
  {
    table: 'vehicle_positions',
    keep: `EXISTS (SELECT 1 FROM panic_incidents i WHERE i.school_id = f.school_id AND i.vehicle_id = f.vehicle_id AND i.resolved_at IS NULL)`,
  },
];

export function retentionDays(value = String(DEFAULT_RETENTION_DAYS)) {
  if (!/^[1-9]\d{0,4}$/.test(value)) throw new Error('LOCATION_RETENTION_DAYS must be a whole number of days from 1 to 99999');
  return Number(value);
}

// Each batch is its own statement and commits on its own, so locks stay short and a stopped run
// loses nothing. The keep rule is checked in the DELETE itself, so a panic opened mid-run is
// respected from the next batch on. Both tables only ever get inserts, so ctid is stable.
export async function purgeLocations(db, { days = process.env.LOCATION_RETENTION_DAYS, batchSize = 1000 } = {}) {
  const window = retentionDays(days);
  const counts = {};
  for (const { table, keep } of targets) {
    counts[table] = 0;
    while (true) {
      const { rowCount } = await db.query(
        `DELETE FROM ${table} WHERE ctid = ANY (ARRAY(
           SELECT f.ctid FROM ${table} f
           WHERE f.received_at < now() - make_interval(days => $1) AND NOT (${keep})
           LIMIT $2))`, [window, batchSize]);
      counts[table] += rowCount ?? 0;
      if (!rowCount || rowCount < batchSize) break;
    }
  }
  // Bus alerts hold a position too.
  counts.trip_alerts = (await db.query('DELETE FROM trip_alerts WHERE opened_at < now() - make_interval(days => $1)', [window])).rowCount ?? 0;
  // Claim refusals only matter for 15 minutes, request budgets for 30 seconds.
  counts.invite_claim_failures = (await db.query("DELETE FROM invite_claim_failures WHERE failed_at < now() - interval '1 day'")).rowCount ?? 0;
  counts.ingest_budgets = (await db.query("DELETE FROM ingest_budgets WHERE available_at < now() - interval '1 hour'")).rowCount ?? 0;
  return counts;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  if (!process.env.DATABASE_URL) throw new Error('DATABASE_URL (the schema owner) is required');
  const client = new pg.Client({ connectionString: process.env.DATABASE_URL });
  await client.connect();
  try {
    console.log(JSON.stringify({ msg: 'purged', days: retentionDays(process.env.LOCATION_RETENTION_DAYS), ...await purgeLocations(client) }));
  } finally {
    await client.end();
  }
}
