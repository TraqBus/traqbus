// Request budgets for location ingest and guardian polling (#19, #98). One row per trip, device or
// user in ingest_budgets, so the limit holds across API instances. GCRA: available_at is when the
// next request is due; a request is let in while that is at most BURST - 1 steps ahead of now, and
// moves it one step on. That allows a burst of BURST, then one request per STEP.
import type { Pool, PoolClient } from 'pg';

export const INGEST_BURST = 30;
export const INGEST_STEP_SECONDS = 1;
export type BudgetKind = 'crew' | 'trip' | 'device' | 'guardian';

// The row lock serializes concurrent requests on one key, and PostgreSQL rechecks the WHERE
// clause against the latest row, so parallel requests cannot overspend the budget.
export async function takeIngestSlot(db: Pool | PoolClient, schoolId: string, kind: BudgetKind, subject: string): Promise<boolean> {
  const result = await db.query(
    `INSERT INTO ingest_budgets (school_id, kind, subject, available_at)
     VALUES ($1, $2, $3, statement_timestamp() + make_interval(secs => $4))
     ON CONFLICT (school_id, kind, subject) DO UPDATE
     SET available_at = greatest(ingest_budgets.available_at, statement_timestamp()) + make_interval(secs => $4)
     WHERE ingest_budgets.available_at <= statement_timestamp() + make_interval(secs => $4 * ($5 - 1))`,
    [schoolId, kind, subject, INGEST_STEP_SECONDS, INGEST_BURST],
  );
  return result.rowCount === 1;
}

// Nothing was stored; the next slot frees within one step. Clients keep the request and resend.
export function ingestLimited(): Response {
  return Response.json({ error: 'Too many requests' }, {
    status: 429, headers: { 'retry-after': String(INGEST_STEP_SECONDS), 'cache-control': 'no-store' },
  });
}
