import type { Pool } from 'pg';
import { DEFAULT_LEAD_MIN } from '../eta/eta.ts';

// Delivery is behind an interface: Expo push today, direct FCM/APNs or SMS later.
export type PushMessage = { to: string; title: string; body: string; data: Record<string, unknown> };
export type PushResult = { ok: true } | { ok: false; unregistered: boolean; error: string };
export interface Notifier {
  // At most CHUNK messages per call. Throws on transport failure; otherwise one result per
  // message, in order.
  send(messages: PushMessage[]): Promise<PushResult[]>;
}
export type OutboxKind = 'trip_started' | 'trip_ended' | 'bus_near';

// Copy carries no location and no child names; the app fetches details after sign-in.
// bus_near names the stop (a guardian with children at two stops can tell them apart) and reads
// the same for a morning pickup and an evening drop-off.
function copyFor(kind: OutboxKind, data: Record<string, unknown>): { title: string; body: string } {
  if (kind === 'trip_started') return { title: 'Bus has started', body: 'Tap to follow the bus live.' };
  if (kind === 'trip_ended') return { title: 'Trip completed', body: 'The bus has finished this trip.' };
  const stop = typeof data.stopName === 'string' && data.stopName ? data.stopName : 'your stop';
  const minutes = typeof data.etaMinutes === 'number' ? data.etaMinutes : null;
  return minutes === null
    ? { title: `Bus is almost at ${stop}`, body: 'Tap to follow live.' }
    : { title: `Bus is about ${minutes} min from ${stop}`, body: 'Tap to follow live.' };
}
export const CHUNK = 100;
export const MAX_ATTEMPTS = 6;
export const LEASE_SECONDS = 60;
// A "bus has started" alert this late is noise; expire it instead of sending.
export const EXPIRE_AFTER_MS = 15 * 60_000;
// A "bus is near" alert minutes late is worse than none: the bus has likely left the stop.
export const BUS_NEAR_EXPIRE_AFTER_MS = 3 * 60_000;

export type DispatchResult = { fannedOut: number; sent: number; retrying: number; failed: number; expired: number };

// Step 1: expand new events into one delivery per recipient device (short transaction).
async function fanOut(pool: Pool): Promise<number> {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const { rows } = await client.query<{ id: string; school_id: string; trip_id: string; kind: OutboxKind; stop_id: string | null; stop_name: string | null; lead: number | null; eta_minutes: number | null }>(
      `SELECT id, school_id, trip_id, kind, payload ->> 'stopId' AS stop_id, payload ->> 'stopName' AS stop_name,
              (payload ->> 'leadMinutes')::int AS lead, (payload ->> 'etaMinutes')::int AS eta_minutes FROM notification_outbox
       WHERE fanned_out_at IS NULL ORDER BY id LIMIT 50 FOR UPDATE SKIP LOCKED`,
    );
    for (const row of rows) {
      // Trip events go to active guardians linked to students on the trip. bus_near narrows that
      // to students whose stop on the trip's own route is the alerted stop.
      await client.query(
        `INSERT INTO notification_deliveries (outbox_id, token, user_id, data)
         SELECT $1, p.token, p.user_id, jsonb_build_object('kind', $4::text, 'schoolId', $2::text, 'tripId', $5::text,
                  'studentIds', to_jsonb(array_agg(DISTINCT ts.student_id ORDER BY ts.student_id)))
                  || CASE WHEN $6::text IS NULL THEN '{}'::jsonb ELSE jsonb_strip_nulls(jsonb_build_object('stopId', $6::text, 'stopName', $7::text, 'etaMinutes', $9::int)) END
         FROM trip_students ts
         JOIN trips t ON t.school_id = ts.school_id AND t.id = ts.trip_id
         LEFT JOIN student_stops ss ON ss.school_id = ts.school_id AND ss.student_id = ts.student_id AND ss.route_id = t.route_id
         JOIN guardian_links g ON g.school_id = ts.school_id AND g.student_id = ts.student_id
         JOIN school_members m ON m.school_id = g.school_id AND m.user_id = g.guardian_id
           AND m.role = 'guardian' AND m.revoked_at IS NULL
         JOIN push_tokens p ON p.user_id = g.guardian_id
         LEFT JOIN guardian_alert_preferences pref ON pref.school_id = ts.school_id AND pref.guardian_id = g.guardian_id
         WHERE ts.school_id = $2 AND ts.trip_id = $3 AND ($4::text <> 'bus_near' OR (ss.stop_id = $6::text AND ($8::int IS NULL OR coalesce(pref.lead_minutes, $10) = $8::int)))
         GROUP BY p.token, p.user_id
         ON CONFLICT (outbox_id, token) DO NOTHING`,
        [row.id, row.school_id, row.trip_id, row.kind, String(row.trip_id), row.kind === 'bus_near' ? row.stop_id : null, row.stop_name, row.lead, row.eta_minutes, DEFAULT_LEAD_MIN],
      );
      await client.query('UPDATE notification_outbox SET fanned_out_at = now() WHERE id = $1', [row.id]);
    }
    await client.query('COMMIT');
    return rows.length;
  } catch (error) {
    await client.query('ROLLBACK').catch(() => {});
    throw error;
  } finally {
    client.release();
  }
}

// Step 2: claim due deliveries under a lease, send with no transaction or lock held, record
// each ticket. A crash between send and record resends after the lease (at-least-once).
export async function dispatchDue(pool: Pool, notifier: Notifier): Promise<DispatchResult> {
  const result: DispatchResult = { fannedOut: await fanOut(pool), sent: 0, retrying: 0, failed: 0, expired: 0 };
  const expired = await pool.query(
    `UPDATE notification_deliveries d SET status = 'expired' FROM notification_outbox o
     WHERE d.outbox_id = o.id AND d.status = 'pending'
       AND o.created_at < now() - make_interval(secs => CASE WHEN o.kind = 'bus_near' THEN $2::double precision ELSE $1::double precision END)`,
    [EXPIRE_AFTER_MS / 1000, BUS_NEAR_EXPIRE_AFTER_MS / 1000],
  );
  // A token that moved to another user (or was removed) must not get the old owner's alert.
  const moved = await pool.query(
    `UPDATE notification_deliveries d SET status = 'expired', last_error = 'token no longer held by recipient'
     WHERE d.status = 'pending' AND NOT EXISTS (
       SELECT 1 FROM push_tokens p WHERE p.token = d.token AND p.user_id = d.user_id)`,
  );
  result.expired = (expired.rowCount ?? 0) + (moved.rowCount ?? 0);
  const { rows: claimed } = await pool.query<{ id: string; token: string; data: Record<string, unknown>; attempts: number; kind: OutboxKind }>(
    `UPDATE notification_deliveries d SET locked_until = now() + make_interval(secs => $2), attempts = d.attempts + 1
     FROM notification_outbox o
     WHERE d.outbox_id = o.id AND d.id IN (
       SELECT id FROM notification_deliveries
       WHERE status = 'pending' AND next_attempt_at <= now() AND (locked_until IS NULL OR locked_until < now())
       ORDER BY id LIMIT $1 FOR UPDATE SKIP LOCKED)
     RETURNING d.id, d.token, d.data, d.attempts, o.kind`,
    [CHUNK, LEASE_SECONDS],
  );
  if (!claimed.length) return result;

  const retry = async (ids: string[], attempts: number[], error: string) => {
    // Exponential backoff 5 s, 10 s, 20 s, ...; give up after MAX_ATTEMPTS.
    await pool.query(
      `UPDATE notification_deliveries d SET locked_until = NULL, last_error = $2,
         status = CASE WHEN d.attempts >= $3 THEN 'failed' ELSE 'pending' END,
         next_attempt_at = now() + make_interval(secs => 5 * power(2, d.attempts - 1))
       WHERE d.id = ANY($1) AND d.status = 'pending'`,
      [ids, error.slice(0, 500), MAX_ATTEMPTS],
    );
    for (const a of attempts) if (a >= MAX_ATTEMPTS) result.failed++; else result.retrying++;
  };

  let tickets: PushResult[];
  try {
    tickets = await notifier.send(claimed.map(d => ({ to: d.token, ...copyFor(d.kind, d.data), data: d.data })));
  } catch (error) {
    await retry(claimed.map(d => d.id), claimed.map(d => d.attempts), String(error));
    return result;
  }
  const sent: string[] = [];
  const gone: { id: string; token: string }[] = [];
  for (const [i, d] of claimed.entries()) {
    const ticket = tickets[i];
    if (ticket?.ok) sent.push(d.id);
    else if (ticket && ticket.unregistered) gone.push(d);
    else await retry([d.id], [d.attempts], ticket ? ticket.error : 'missing ticket');
  }
  if (sent.length) {
    await pool.query("UPDATE notification_deliveries SET status = 'sent', locked_until = NULL WHERE id = ANY($1) AND status = 'pending'", [sent]);
    result.sent = sent.length;
  }
  if (gone.length) {
    await pool.query("UPDATE notification_deliveries SET status = 'failed', locked_until = NULL, last_error = 'DeviceNotRegistered' WHERE id = ANY($1) AND status = 'pending'", [gone.map(d => d.id)]);
    await pool.query('DELETE FROM push_tokens WHERE token = ANY($1)', [gone.map(d => d.token)]);
    result.failed += gone.length;
  }
  return result;
}

// Polls the outbox; one pass at a time. Returns a stop function for shutdown.
export function startDispatcher(pool: Pool, notifier: Notifier, onResult: (r: DispatchResult) => void,
  onError: (error: unknown) => void, intervalMs = 2000): () => void {
  let running = false;
  const timer = setInterval(() => {
    if (running) return;
    running = true;
    dispatchDue(pool, notifier)
      .then(r => { if (r.fannedOut || r.sent || r.retrying || r.failed || r.expired) onResult(r); })
      .catch(onError)
      .finally(() => { running = false; });
  }, intervalMs);
  timer.unref();
  return () => clearInterval(timer);
}
