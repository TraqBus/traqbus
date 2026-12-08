import type { Pool } from 'pg';

// Delivery is behind an interface: Expo push today, direct FCM/APNs or SMS later.
export type PushMessage = { to: string; title: string; body: string; data: Record<string, unknown> };
export type PushResult = { ok: true } | { ok: false; unregistered: boolean; error: string };
export interface Notifier {
  // Throws on transport failure (retried); per-message results otherwise, in order.
  send(messages: PushMessage[]): Promise<PushResult[]>;
}
export type OutboxKind = 'trip_started' | 'trip_ended';

// Copy carries no location and no child names; the app fetches details after sign-in.
const COPY: Record<OutboxKind, { title: string; body: string }> = {
  trip_started: { title: 'Bus has started', body: 'Tap to follow the bus live.' },
  trip_ended: { title: 'Trip completed', body: 'The bus has finished this trip.' },
};
export const MAX_ATTEMPTS = 6;
// A "bus has started" alert that is this late is noise; drop it instead of sending.
export const EXPIRE_AFTER_MS = 15 * 60_000;

type Due = { id: string; school_id: string; trip_id: string; kind: OutboxKind; attempts: number; age_ms: number };

export async function dispatchDue(pool: Pool, notifier: Notifier, limit = 20): Promise<{ sent: number; failed: number; expired: number }> {
  const totals = { sent: 0, failed: 0, expired: 0 };
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    // SKIP LOCKED lets several API instances drain the outbox without double-sending.
    const { rows } = await client.query<Due>(
      `SELECT id, school_id, trip_id, kind, attempts,
              (extract(epoch FROM now() - created_at) * 1000)::bigint AS age_ms
       FROM notification_outbox
       WHERE sent_at IS NULL AND attempts < $2 AND next_attempt_at <= now()
       ORDER BY id LIMIT $1 FOR UPDATE SKIP LOCKED`,
      [limit, MAX_ATTEMPTS],
    );
    for (const row of rows) {
      if (Number(row.age_ms) > EXPIRE_AFTER_MS) {
        await client.query("UPDATE notification_outbox SET sent_at = now(), last_error = 'expired' WHERE id = $1", [row.id]);
        totals.expired++;
        continue;
      }
      // Active guardians of students on this trip, with a registered device.
      const { rows: recipients } = await client.query<{ token: string; students: string[] }>(
        `SELECT p.token, array_agg(DISTINCT ts.student_id ORDER BY ts.student_id) AS students
         FROM trip_students ts
         JOIN guardian_links g ON g.school_id = ts.school_id AND g.student_id = ts.student_id
         JOIN school_members m ON m.school_id = g.school_id AND m.user_id = g.guardian_id
           AND m.role = 'guardian' AND m.revoked_at IS NULL
         JOIN push_tokens p ON p.user_id = g.guardian_id
         WHERE ts.school_id = $1 AND ts.trip_id = $2
         GROUP BY p.token ORDER BY p.token`,
        [row.school_id, row.trip_id],
      );
      try {
        const messages = recipients.map(r => ({
          to: r.token, ...COPY[row.kind],
          data: { kind: row.kind, schoolId: row.school_id, tripId: row.trip_id, studentIds: r.students },
        }));
        const results = messages.length ? await notifier.send(messages) : [];
        const gone = recipients.filter((_, i) => results[i] && !results[i].ok && (results[i] as { unregistered: boolean }).unregistered);
        if (gone.length) await client.query('DELETE FROM push_tokens WHERE token = ANY($1)', [gone.map(r => r.token)]);
        await client.query('UPDATE notification_outbox SET sent_at = now(), attempts = attempts + 1 WHERE id = $1', [row.id]);
        totals.sent++;
      } catch (error) {
        // Transport failure: retry with exponential backoff (5 s, 10 s, 20 s, ...).
        await client.query(
          `UPDATE notification_outbox SET attempts = attempts + 1, last_error = $2,
             next_attempt_at = now() + make_interval(secs => 5 * power(2, attempts))
           WHERE id = $1`,
          [row.id, String(error).slice(0, 500)],
        );
        totals.failed++;
      }
    }
    await client.query('COMMIT');
    return totals;
  } catch (error) {
    await client.query('ROLLBACK').catch(() => {});
    throw error;
  } finally {
    client.release();
  }
}

// Polls the outbox; one pass at a time. Returns a stop function for shutdown.
export function startDispatcher(pool: Pool, notifier: Notifier, onResult: (r: Awaited<ReturnType<typeof dispatchDue>>) => void,
  onError: (error: unknown) => void, intervalMs = 2000): () => void {
  let running = false;
  const timer = setInterval(() => {
    if (running) return;
    running = true;
    dispatchDue(pool, notifier)
      .then(result => { if (result.sent || result.failed || result.expired) onResult(result); })
      .catch(onError)
      .finally(() => { running = false; });
  }, intervalMs);
  timer.unref();
  return () => clearInterval(timer);
}
