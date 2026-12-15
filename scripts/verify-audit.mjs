// Checks the trip audit log hash chains (#100, ADR 0016) and prints one JSON line per school:
// whether it is intact, how many rows were checked, the head (to note down or compare with a
// printed report), and the first broken link if any. Exits 1 when any chain is broken.
//   DATABASE_URL=... node scripts/verify-audit.mjs [schoolId ...]
// With no school ids it checks every school that has a chain. Read only; the runtime role is enough.
import { pathToFileURL } from 'node:url';
import { createReadStream } from 'node:fs';
import { createInterface } from 'node:readline';
import pg from 'pg';
import { GENESIS, verifyChain, verifyRows } from '../apps/api/src/compliance/audit.ts';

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

// node scripts/verify-audit.mjs --file trip-audit.ndjson
export async function verifyExport(lines) {
  let manifest, head = null, checked = 0, state = { seq: 1, prevHash: GENESIS };
  for await (const line of lines) {
    const row = JSON.parse(line);
    if (!manifest) {
      if (typeof row?.schoolId !== 'string' || !(row.head === null ||
        (Number.isSafeInteger(row.head?.seq) && row.head.seq > 0 && /^[a-f0-9]{64}$/.test(row.head.hash)))) {
        throw new Error('Invalid audit export header');
      }
      manifest = row;
      continue;
    }
    if (row.school_id !== manifest.schoolId) throw new Error('School differs from the export header');
    const page = verifyRows([row], state);
    if (!page.ok) return { ok: false, checked, head, firstBroken: page.firstBroken };
    head = page.head;
    state = page.next;
    checked++;
  }
  if (!manifest || head?.seq !== manifest.head?.seq || head?.hash !== manifest.head?.hash) throw new Error('Incomplete or inconsistent audit export');
  return { schoolId: manifest.schoolId, ok: true, checked, head };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  if (process.argv[2] === '--file') {
    const input = createReadStream(process.argv[3]);
    try {
      const result = await verifyExport(createInterface({ input, crlfDelay: Infinity }));
      console.log(JSON.stringify(result));
      process.exitCode = result.ok ? 0 : 1;
    } finally {
      input.destroy();
    }
  } else {
    const url = process.env.DATABASE_URL;
    if (!url) { console.error('DATABASE_URL is required'); process.exit(2); }
    const results = await verifyAll(url, process.argv.slice(2));
    for (const r of results) console.log(JSON.stringify(r));
    process.exitCode = results.every(r => r.ok) ? 0 : 1;
  }
}
