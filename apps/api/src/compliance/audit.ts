// Trip audit log check (#100, ADR 0015). Walks one school's hash chain in order and reports the
// first broken link: a missing or reordered row, a link that does not point at the previous hash,
// a hash that does not match its row, or a row whose columns differ from what was hashed. The
// head (last sequence and hash) is what a school can write down or print to anchor the chain.
// This runs outside the database on purpose: it trusts only sha256 and the stored text.
import { createHash } from 'node:crypto';
import { isDeepStrictEqual } from 'node:util';
import type { Pool } from 'pg';

export const GENESIS = '0'.repeat(64);
export type AuditRow = {
  school_id: string; seq: string | number; kind: string; trip_id: string | null; recorded_at: Date | string;
  event: unknown; canonical: string; prev_hash: string; hash: string;
};
export type ChainReport = {
  ok: boolean; checked: number;
  head: { seq: number; hash: string; at: string } | null;
  firstBroken: { seq: number; reason: string } | null;
};

export const hashOf = (prevHash: string, canonical: string) => createHash('sha256').update(prevHash + canonical, 'utf8').digest('hex');

function problem(row: AuditRow, expectedSeq: number, prevHash: string): string | undefined {
  const seq = Number(row.seq);
  if (seq !== expectedSeq) return `expected sequence ${expectedSeq}, found ${seq} (a row is missing or out of order)`;
  if (row.prev_hash !== prevHash) return 'link does not match the previous row';
  if (hashOf(row.prev_hash, row.canonical) !== row.hash) return 'hash does not match the row';
  let c: Record<string, unknown>;
  try { c = JSON.parse(row.canonical); } catch { return 'hashed text is not JSON'; }
  const at = new Date(row.recorded_at).toISOString().slice(0, 23);
  if (c.schoolId !== row.school_id || c.seq !== seq || c.kind !== row.kind || (c.tripId ?? null) !== row.trip_id
    || typeof c.at !== 'string' || c.at.slice(0, 23) !== at || !isDeepStrictEqual(c.event, row.event)) {
    return 'row differs from what was hashed';
  }
  return undefined;
}

// Pure check over rows in sequence order (tests use it directly).
export function verifyRows(rows: Iterable<AuditRow>, start = { seq: 1, prevHash: GENESIS }): ChainReport & { next: { seq: number; prevHash: string } } {
  let expected = start.seq, prevHash = start.prevHash, checked = 0;
  let head: ChainReport['head'] = null;
  for (const row of rows) {
    const reason = problem(row, expected, prevHash);
    if (reason) return { ok: false, checked, head, firstBroken: { seq: Number(row.seq), reason }, next: { seq: expected, prevHash } };
    checked++;
    head = { seq: Number(row.seq), hash: row.hash, at: new Date(row.recorded_at).toISOString() };
    expected = Number(row.seq) + 1;
    prevHash = row.hash;
  }
  return { ok: true, checked, head, firstBroken: null, next: { seq: expected, prevHash } };
}

// The whole chain of one school, read in pages so a long chain does not sit in memory.
export async function verifyChain(pool: Pool, schoolId: string, pageSize = 1000): Promise<ChainReport> {
  let state = { seq: 1, prevHash: GENESIS }, checked = 0, after = 0;
  let head: ChainReport['head'] = null;
  for (;;) {
    const { rows } = await pool.query<AuditRow>(
      `SELECT school_id, seq, kind, trip_id::text, recorded_at, event, canonical, prev_hash, hash FROM trip_audit_log
       WHERE school_id = $1 AND seq > $2 ORDER BY seq LIMIT $3`, [schoolId, after, pageSize]);
    const page = verifyRows(rows, state);
    checked += page.checked;
    head = page.head ?? head;
    if (!page.ok) return { ok: false, checked, head, firstBroken: page.firstBroken };
    if (rows.length < pageSize) return { ok: true, checked, head, firstBroken: null };
    state = page.next;
    after = Number(rows[rows.length - 1].seq);
  }
}
