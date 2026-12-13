// Request budgets for location ingest and guardian polling (#19, #98). One row per trip, device or
// user in ingest_budgets, so the limit holds across API instances. GCRA: available_at is when the
// next request is due; a request is let in while that is at most BURST - 1 steps ahead of now, and
// moves it one step on. That allows a burst of BURST, then one request per STEP.
import type { Pool, PoolClient } from 'pg';

export type BudgetKind = 'crew' | 'trip' | 'device' | 'guardian';
// Crew phones replay their offline queue one fix per request, so crew and trip budgets allow
// 5 per second: a phone back from 30 minutes offline (about 360 fixes) catches up in about a
// minute. Devices and guardian polling stay at 1 per second.
export const BUDGETS: Record<BudgetKind, { burst: number; stepSeconds: number }> = {
  // The crew budget is checked before the body is read (it guards the login against floods of
  // requests that never reach a trip), so resends of stored fixes do spend it. It is twice the trip
  // budget, so for a real trip the trip budget, which only new fixes spend, is the one that binds.
  crew: { burst: 240, stepSeconds: 0.1 },
  trip: { burst: 120, stepSeconds: 0.2 },
  device: { burst: 30, stepSeconds: 1 },
  guardian: { burst: 30, stepSeconds: 1 },
};
export const INGEST_BURST = BUDGETS.device.burst;
export const INGEST_STEP_SECONDS = BUDGETS.device.stepSeconds;

// The row lock serializes concurrent requests on one key, and PostgreSQL rechecks the WHERE
// clause against the latest row, so parallel requests cannot overspend the budget.
export async function takeIngestSlot(db: Pool | PoolClient, schoolId: string, kind: BudgetKind, subject: string): Promise<boolean> {
  const result = await db.query(
    `INSERT INTO ingest_budgets (school_id, kind, subject, available_at)
     VALUES ($1, $2, $3, statement_timestamp() + make_interval(secs => $4))
     ON CONFLICT (school_id, kind, subject) DO UPDATE
     SET available_at = greatest(ingest_budgets.available_at, statement_timestamp()) + make_interval(secs => $4)
     WHERE ingest_budgets.available_at <= statement_timestamp() + make_interval(secs => $4 * ($5 - 1))`,
    [schoolId, kind, subject, BUDGETS[kind].stepSeconds, BUDGETS[kind].burst],
  );
  return result.rowCount === 1;
}

// Nothing was stored; the next slot frees within one step. Clients keep the request and resend.
export function ingestLimited(): Response {
  return Response.json({ error: 'Too many requests' }, {
    status: 429, headers: { 'retry-after': '1', 'cache-control': 'no-store' },
  });
}
