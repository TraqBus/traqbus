// Checks the trip audit log hash chains (#100, ADR 0015) and prints one JSON line per school:
// whether it is intact, how many rows were checked, the head (to note down or compare with a
// printed report), and the first broken link if any. Exits 1 when any chain is broken.
//   DATABASE_URL=... node scripts/verify-audit.mjs [schoolId ...]
// With no school ids it checks every school that has a chain. Read only; the runtime role is enough.
import { pathToFileURL } from 'node:url';
import pg from 'pg';
import { verifyChain } from '../apps/api/src/compliance/audit.ts';

export async function verifyAll(connectionString, schoolIds = []) {
  const pool = new pg.Pool({ connectionString, max: 1 });
  try {
    const ids = schoolIds.length ? schoolIds
      : (await pool.query('SELECT DISTINCT school_id FROM trip_audit_log ORDER BY school_id')).rows.map(r => r.school_id);
    const results = [];
    for (const schoolId of ids) results.push({ schoolId, ...(await verifyChain(pool, schoolId)) });
    return results;
  } finally {
    await pool.end();
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const url = process.env.DATABASE_URL;
  if (!url) { console.error('DATABASE_URL is required'); process.exit(2); }
  const results = await verifyAll(url, process.argv.slice(2));
  for (const r of results) console.log(JSON.stringify(r));
  process.exit(results.every(r => r.ok) ? 0 : 1);
}
