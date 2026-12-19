import type { Pool } from 'pg';
import { isLang, isReasonCode, locale, translator, type Lang } from '../../../../packages/i18n/src/index.ts';

// Delivery is behind an interface: Expo push today, direct FCM/APNs or SMS later.
export type PushMessage = { to: string; title: string; body: string; data: Record<string, unknown> };
export type PushResult = { ok: true; ticketId?: string } | { ok: false; unregistered: boolean; error: string };
export interface Notifier {
  // At most CHUNK messages per call. Throws on transport failure; otherwise one result per
  // message, in order.
  send(messages: PushMessage[]): Promise<PushResult[]>;
  // At most RECEIPT_CHUNK ids. Answer per ticket id; ids without a receipt yet are left out.
  receipts?(ticketIds: string[]): Promise<Record<string, PushResult>>;
}
export type OutboxKind = 'trip_started' | 'trip_ended' | 'bus_near' | 'student_boarded' | 'student_dropped'
  | 'student_absent' | 'trip_cancelled' | 'trip_delayed' | 'trip_changed' | 'trip_signal_lost' | 'announcement' | 'complaint_update';
// Trip exceptions (ADR 0015): sent to every guardian on the trip, with these payload fields added.
const EXCEPTION_KINDS = new Set<OutboxKind>(['trip_cancelled', 'trip_delayed', 'trip_changed']);

// School buses run in India; show times in IST. (Per-school time zones when a school needs it.)
const clock = (ms: number, lang: Lang) => new Date(ms).toLocaleTimeString(locale(lang), { timeZone: 'Asia/Kolkata', hour: 'numeric', minute: '2-digit', hour12: true });

// Copy carries no location and no child names; the app fetches details after sign-in.
// bus_near names the stop (a guardian with children at two stops can tell them apart) and reads
// the same for a morning pickup and an evening drop-off.
// ageMs: time since the event was created, so a delayed delivery does not show stale minutes.
// Long estimates are rounded and hedged; they come with a follow-up alert near the stop.
// lang: the guardian's chosen language, read at send time (English until they choose).
export function copyFor(kind: OutboxKind, data: Record<string, unknown>, ageMs = 0, lang: Lang = 'en'): { title: string; body: string } {
  const t = translator(lang);
  if (kind === 'trip_started') return { title: t('push.started'), body: t('push.followLive') };
  if (kind === 'trip_ended') return { title: t('push.ended'), body: t('push.endedBody') };
  if (kind === 'trip_cancelled') {
    // 'other' says nothing useful, so parents get the general message.
    const code = isReasonCode(data.reasonCode) && data.reasonCode !== 'other' ? data.reasonCode : null;
    return { title: t('push.cancelled'), body: code ? t('cancel.reasonBody', { reason: t(`reason.${code}`) }) : t('push.cancelledBody') };
  }
  if (kind === 'trip_signal_lost') return { title: t('push.signalLost'), body: t('push.signalLostBody') };
  if (kind === 'trip_delayed') {
    const n = typeof data.minutes === 'number' ? data.minutes : null;
    if (n === 0) return { title: t('push.onTime'), body: t('push.tapLive') };
    return n === null ? { title: t('push.late'), body: t('push.tapLive') } : { title: t('push.lateBy', { n }), body: t('push.lateBody') };
  }
  if (kind === 'trip_changed') {
    const bus = typeof data.registration === 'string' && data.registration ? data.registration : null;
    if (bus) return { title: t('push.busChanged', { bus }), body: t(data.crewChanged === true ? 'push.crewChangedToo' : 'push.changedBody') };
    if (data.registration === null) return { title: t('push.busRemoved'), body: t(data.crewChanged === true ? 'push.crewChangedToo' : 'push.changedBody') };
    return { title: t('push.crewChanged'), body: t('push.changedBody') };
  }
  // The words themselves stay in the app: a message may name a child, and pushes pass through Expo.
  if (kind === 'announcement') return { title: t(data.messageKind === 'emergency' ? 'push.messageUrgent' : data.messageKind === 'route_change' ? 'push.messageRoute' : data.messageKind === 'holiday' ? 'push.messageHoliday' : 'push.message'), body: t('push.messageBody') };
  if (kind === 'complaint_update') return { title: t(data.replied ? 'push.complaint' : 'push.complaintStatus'), body: t('push.messageBody') };
  if (kind === 'student_absent') return { title: t('push.absent'), body: t('push.absentBody') };
  if (kind === 'student_boarded' || kind === 'student_dropped') {
    const at = typeof data.at === 'number' ? t('push.at', { time: clock(data.at, lang) }) + ' ' : '';
    return kind === 'student_boarded'
      ? { title: t('push.boarded'), body: at + t('push.tapLive') }
      : { title: t('push.dropped'), body: at + t('push.byCrew') };
  }
  const stop = typeof data.stopName === 'string' && data.stopName ? data.stopName : t('push.yourStop');
  const raw = typeof data.etaMinutes === 'number' ? data.etaMinutes - Math.floor(ageMs / 60_000) : null;
  if (raw === null || raw < 1) return { title: t('push.almost', { stop }), body: t('push.tapLive') };
  if (raw >= 15) return { title: t('push.roughly', { n: Math.round(raw / 5) * 5, stop }), body: t('push.again') };
  return { title: t('push.about', { n: raw, stop }), body: t('push.tapLive') };
}
export const CHUNK = 100;
const FAN_OUT = 100;
export const MAX_ATTEMPTS = 6;
export const LEASE_SECONDS = 60;
// A "bus has started" alert this late is noise; expire it instead of sending.
export const EXPIRE_AFTER_MS = 15 * 60_000;
// A "bus is near" alert minutes late is worse than none: the bus has likely left the stop.
export const BUS_NEAR_EXPIRE_AFTER_MS = 3 * 60_000;

// Boarding pushes wait this long so a wrong tap can be undone before the parent hears of it;
// at send time the child's latest mark must still match, or nothing is sent.
export const ATTENDANCE_HOLD_SECONDS = 60;

export type DispatchResult = { fannedOut: number; sent: number; retrying: number; failed: number; expired: number };

// Step 1: expand new events into one delivery per recipient device (short transaction).
async function fanOut(pool: Pool): Promise<number> {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const { rows } = await client.query<{ id: string; school_id: string; trip_id: string | null; kind: OutboxKind; payload: Record<string, unknown>; off: boolean }>(
      `SELECT id, school_id, trip_id, kind, payload,
         EXISTS (SELECT 1 FROM schools s WHERE s.id = school_id AND kind = ANY(s.push_off)) AS off FROM notification_outbox
       WHERE fanned_out_at IS NULL AND (not_before IS NULL OR not_before <= now())
         AND (kind NOT IN ('student_boarded', 'student_dropped', 'student_absent') OR created_at <= now() - make_interval(secs => $1))
       ORDER BY (kind = 'bus_near') DESC, id LIMIT $2 FOR UPDATE SKIP LOCKED`,
      [ATTENDANCE_HOLD_SECONDS, FAN_OUT],
    );
    for (const row of rows) {
      // The school turned this kind of push off (ADR 0019).
      if (row.off) { await client.query('UPDATE notification_outbox SET fanned_out_at = now() WHERE id = $1', [row.id]); continue; }
      if (row.kind === 'announcement' || row.kind === 'complaint_update') {
        // No trip: the parents fixed when the message was sent, or the one who wrote the complaint.
        const { announcementId = null, guardianId = null, messageKind = null, replied = null } = row.payload as { announcementId?: string; guardianId?: string; messageKind?: string; replied?: boolean };
        await client.query(
          `INSERT INTO notification_deliveries (outbox_id, token, user_id, data)
           SELECT $1, p.token, p.user_id, jsonb_strip_nulls(jsonb_build_object('kind', $3::text, 'schoolId', $2::text, 'messageKind', $6::text, 'replied', $7::boolean))
           FROM school_members m JOIN push_tokens p ON p.user_id = m.user_id
           WHERE m.school_id = $2 AND m.role = 'guardian' AND m.revoked_at IS NULL
             AND (m.user_id = $5 OR EXISTS (SELECT 1 FROM announcement_recipients r
               WHERE r.school_id = $2 AND r.announcement_id = $4::uuid AND r.guardian_id = m.user_id))
           ON CONFLICT (outbox_id, token) DO NOTHING`,
          [row.id, row.school_id, row.kind, announcementId, guardianId, messageKind, replied]);
        await client.query('UPDATE notification_outbox SET fanned_out_at = now() WHERE id = $1', [row.id]);
        continue;
      }
      if (row.kind === 'student_boarded' || row.kind === 'student_dropped' || row.kind === 'student_absent') {
        // Addressed to the guardians of one student on this trip (still linked and active).
        const { studentId, at, eventId } = row.payload as { studentId: string; at: number; eventId: string };
        await client.query(
          `INSERT INTO notification_deliveries (outbox_id, token, user_id, data)
           SELECT $1, p.token, p.user_id, jsonb_build_object('kind', $4::text, 'schoolId', $2::text, 'tripId', $3::text,
                    'studentIds', jsonb_build_array($5::text), 'at', $6::bigint)
           FROM trip_students ts
           JOIN guardian_links g ON g.school_id = ts.school_id AND g.student_id = ts.student_id
           JOIN school_members m ON m.school_id = g.school_id AND m.user_id = g.guardian_id
             AND m.role = 'guardian' AND m.revoked_at IS NULL
           JOIN push_tokens p ON p.user_id = g.guardian_id
           WHERE ts.school_id = $2 AND ts.trip_id = $3::uuid AND ts.student_id = $5
             -- This tap is still the child's latest mark: an undo or any newer mark within the hold
             -- (including a re-mark of the same kind, which sends its own push) cancels this one.
             AND (SELECT a.client_event_id FROM attendance_events a
                  WHERE a.school_id = ts.school_id AND a.trip_id = ts.trip_id AND a.student_id = ts.student_id
                  ORDER BY a.recorded_at DESC, a.id DESC LIMIT 1) = $7::uuid
           GROUP BY p.token, p.user_id
           ON CONFLICT (outbox_id, token) DO NOTHING`,
          [row.id, row.school_id, String(row.trip_id), row.kind, studentId, at, eventId],
        );
        await client.query('UPDATE notification_outbox SET fanned_out_at = now() WHERE id = $1', [row.id]);
        continue;
      }
      if (row.kind === 'bus_near') {
        // Addressed to one guardian, decided by the evaluator; still re-checks the link, the
        // membership and that the child's stop on this trip's route is this stop.
        const { stopId, stopName, guardianId, etaMinutes, phase, suppressed } = row.payload as Record<string, string | number | boolean | null>;
        if (suppressed !== true) await client.query(
          `INSERT INTO notification_deliveries (outbox_id, token, user_id, data)
           SELECT $1, p.token, p.user_id, jsonb_strip_nulls(jsonb_build_object('kind', 'bus_near', 'schoolId', $2::text, 'tripId', $3::text,
                    'studentIds', to_jsonb(array_agg(DISTINCT ts.student_id ORDER BY ts.student_id)),
                    'stopId', $4::text, 'stopName', $5::text, 'etaMinutes', $7::int, 'phase', $8::text))
           FROM trip_students ts
           JOIN trips t ON t.school_id = ts.school_id AND t.id = ts.trip_id
           JOIN student_stops ss ON ss.school_id = ts.school_id AND ss.student_id = ts.student_id AND ss.route_id = t.route_id
           JOIN guardian_links g ON g.school_id = ts.school_id AND g.student_id = ts.student_id
           JOIN school_members m ON m.school_id = g.school_id AND m.user_id = g.guardian_id
             AND m.role = 'guardian' AND m.revoked_at IS NULL
           JOIN push_tokens p ON p.user_id = g.guardian_id
           WHERE ts.school_id = $2 AND ts.trip_id = $3::uuid AND stop_on(ss.school_id, ss.route_id, ss.stop_id, (now() AT TIME ZONE 'Asia/Kolkata')::date) = $4 AND g.guardian_id = $6
           GROUP BY p.token, p.user_id
           ON CONFLICT (outbox_id, token) DO NOTHING`,
          [row.id, row.school_id, String(row.trip_id), stopId, stopName, guardianId, etaMinutes, phase],
        );
        await client.query('UPDATE notification_outbox SET fanned_out_at = now() WHERE id = $1', [row.id]);
        continue;
      }
      // Trip events go to active guardians linked to students on the trip. A delay, bus change or
      // signal loss queued before the trip was cancelled or finished is dropped (the row is still marked done).
      const extra = EXCEPTION_KINDS.has(row.kind) ? row.payload : {};
      await client.query(
        `INSERT INTO notification_deliveries (outbox_id, token, user_id, data)
         SELECT $1, p.token, p.user_id, jsonb_build_object('kind', $4::text, 'schoolId', $2::text, 'tripId', $5::text,
                  'studentIds', to_jsonb(array_agg(DISTINCT ts.student_id ORDER BY ts.student_id))) || $6::jsonb
         FROM trip_students ts
         JOIN guardian_links g ON g.school_id = ts.school_id AND g.student_id = ts.student_id
         JOIN school_members m ON m.school_id = g.school_id AND m.user_id = g.guardian_id
           AND m.role = 'guardian' AND m.revoked_at IS NULL
         JOIN push_tokens p ON p.user_id = g.guardian_id
         WHERE ts.school_id = $2 AND ts.trip_id = $3
           AND ($4 NOT IN ('trip_delayed', 'trip_changed', 'trip_signal_lost') OR EXISTS (SELECT 1 FROM trips t
             WHERE t.school_id = ts.school_id AND t.id = ts.trip_id AND t.status IN ('scheduled', 'active')
               AND ($4 <> 'trip_delayed' OR t.service_date = (now() AT TIME ZONE 'Asia/Kolkata')::date)))
         GROUP BY p.token, p.user_id
         ON CONFLICT (outbox_id, token) DO NOTHING`,
        [row.id, row.school_id, row.trip_id, row.kind, String(row.trip_id), JSON.stringify(extra)],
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
       AND coalesce(o.not_before, o.created_at) < now() - make_interval(secs => CASE WHEN o.kind = 'bus_near' THEN $2::double precision ELSE $1::double precision END)`,
    [EXPIRE_AFTER_MS / 1000, BUS_NEAR_EXPIRE_AFTER_MS / 1000],
  );
  // A token that moved to another user (or was removed) must not get the old owner's alert.
  const moved = await pool.query(
    `UPDATE notification_deliveries d SET status = 'expired', last_error = 'token no longer held by recipient'
     WHERE d.status = 'pending' AND NOT EXISTS (
       SELECT 1 FROM push_tokens p WHERE p.token = d.token AND p.user_id = d.user_id)`,
  );
  result.expired = (expired.rowCount ?? 0) + (moved.rowCount ?? 0);
  const { rows: claimed } = await pool.query<{ id: string; token: string; data: Record<string, unknown>; attempts: number; kind: OutboxKind; age_ms: string; language: string | null }>(
    `UPDATE notification_deliveries d SET locked_until = now() + make_interval(secs => $2), attempts = d.attempts + 1
     FROM notification_outbox o
     WHERE d.outbox_id = o.id AND d.id IN (
       SELECT id FROM notification_deliveries
       WHERE status = 'pending' AND next_attempt_at <= now() AND (locked_until IS NULL OR locked_until < now())
       -- A message to the whole school must not hold up a bus that is minutes away.
       ORDER BY (data ->> 'kind' = 'bus_near') DESC NULLS LAST, id LIMIT $1 FOR UPDATE SKIP LOCKED)
     RETURNING d.id, d.token, d.data, d.attempts, o.kind, (extract(epoch FROM (now() - o.created_at)) * 1000)::bigint AS age_ms,
       -- Read at send time, so a language chosen after the event still applies.
       (SELECT gp.language FROM guardian_alert_preferences gp WHERE gp.school_id = o.school_id AND gp.guardian_id = d.user_id) AS language`,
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
    tickets = await notifier.send(claimed.map(d => ({ to: d.token, ...copyFor(d.kind, d.data, Number(d.age_ms), isLang(d.language) ? d.language : 'en'), data: d.data })));
  } catch (error) {
    await retry(claimed.map(d => d.id), claimed.map(d => d.attempts), String(error));
    return result;
  }
  const sent: string[] = [];
  const ticketIds: (string | null)[] = [];
  const gone: { id: string; token: string }[] = [];
  for (const [i, d] of claimed.entries()) {
    const ticket = tickets[i];
    if (ticket?.ok) { sent.push(d.id); ticketIds.push(ticket.ticketId ?? null); }
    else if (ticket && ticket.unregistered) gone.push(d);
    else await retry([d.id], [d.attempts], ticket ? ticket.error : 'missing ticket');
  }
  if (sent.length) {
    await pool.query(
      `UPDATE notification_deliveries d SET status = 'sent', locked_until = NULL, sent_at = now(), ticket_id = s.ticket
       FROM unnest($1::bigint[], $2::text[]) AS s(id, ticket) WHERE d.id = s.id AND d.status = 'pending'`, [sent, ticketIds]);
    result.sent = sent.length;
  }
  if (gone.length) {
    await pool.query("UPDATE notification_deliveries SET status = 'failed', locked_until = NULL, last_error = 'DeviceNotRegistered' WHERE id = ANY($1) AND status = 'pending'", [gone.map(d => d.id)]);
    await pool.query('DELETE FROM push_tokens WHERE token = ANY($1)', [gone.map(d => d.token)]);
    result.failed += gone.length;
  }
  return result;
}

// Expo: receipts are ready about 15 minutes after a send and kept for a day.
export const RECEIPT_AFTER_MS = 15 * 60_000;
export const RECEIPT_KEPT_MS = 24 * 3600_000;
export const RECEIPT_CHUNK = 300;
export type ReceiptResult = { checked: number; failed: number };

// Step 3: read receipts for sent pushes. A refused message is marked failed with Expo's error,
// and a token Expo says is unregistered is removed. Two instances checking the same rows write
// the same answer, so no lock is taken.
// shortcut: a receipt error is final (no resend, even for MessageRateExceeded); resend if pilot
// receipts show rate errors.
export async function checkReceipts(pool: Pool, notifier: Notifier): Promise<ReceiptResult> {
  const result = { checked: 0, failed: 0 };
  if (!notifier.receipts) return result;
  // Rows Expo had no answer for go behind rows not yet asked, so a backlog cannot starve newer ones.
  const { rows } = await pool.query<{ id: string; token: string; ticket_id: string; stale: boolean; sent_at: Date }>(
    `SELECT id, token, ticket_id, sent_at, sent_at < now() - make_interval(secs => $2) AS stale FROM notification_deliveries
     WHERE ticket_id IS NOT NULL AND receipt IS NULL AND sent_at <= now() - make_interval(secs => $1)
     ORDER BY receipt_asked_at NULLS FIRST, sent_at LIMIT $3`, [RECEIPT_AFTER_MS / 1000, RECEIPT_KEPT_MS / 1000, RECEIPT_CHUNK]);
  if (!rows.length) return result;
  const receipts = await notifier.receipts(rows.map(r => r.ticket_id));
  const ids: string[] = [], answers: string[] = [], waiting: string[] = [];
  const gone: { token: string; sentAt: Date }[] = [];
  for (const row of rows) {
    const receipt = receipts[row.ticket_id];
    if (!receipt && !row.stale) { waiting.push(row.id); continue; }
    ids.push(row.id);
    answers.push(!receipt ? 'unavailable' : receipt.ok ? 'ok' : receipt.error.slice(0, 500));
    if (receipt && !receipt.ok) { result.failed++; if (receipt.unregistered) gone.push({ token: row.token, sentAt: row.sent_at }); }
  }
  if (ids.length) {
    await pool.query(
      `UPDATE notification_deliveries d SET receipt = s.answer,
         status = CASE WHEN s.answer IN ('ok', 'unavailable') THEN d.status ELSE 'failed' END,
         last_error = CASE WHEN s.answer IN ('ok', 'unavailable') THEN d.last_error ELSE s.answer END
       FROM unnest($1::bigint[], $2::text[]) AS s(id, answer) WHERE d.id = s.id`, [ids, answers]);
  }
  if (waiting.length) await pool.query('UPDATE notification_deliveries SET receipt_asked_at = now() WHERE id = ANY($1)', [waiting]);
  // Only a registration older than the send: the app may have registered the same token again since.
  if (gone.length) {
    await pool.query(
      `DELETE FROM push_tokens p USING unnest($1::text[], $2::timestamptz[]) AS g(token, sent_at)
       WHERE p.token = g.token AND p.updated_at <= g.sent_at`, [gone.map(g => g.token), gone.map(g => g.sentAt)]);
  }
  result.checked = ids.length;
  return result;
}

// Polls the outbox; one pass at a time. Returns a stop function for shutdown.
export function startDispatcher(pool: Pool, notifier: Notifier, onResult: (r: DispatchResult | ReceiptResult) => void,
  onError: (error: unknown) => void, intervalMs = 2000): () => void {
  let running = false;
  let passes = 0;
  const timer = setInterval(() => {
    if (running) return;
    running = true;
    // Receipts about once a minute: a receipt is not ready for 15 minutes anyway.
    const receipts = passes++ % 30 === 0;
    // A full batch means more is waiting (a school run starting, a message to every parent), so go on at once.
    (async () => {
      for (let more = true, n = 0; more && n < 20; n++) {
        const r = await dispatchDue(pool, notifier);
        if (r.fannedOut || r.sent || r.retrying || r.failed || r.expired) onResult(r);
        more = r.fannedOut === FAN_OUT || r.sent === CHUNK;
      }
    })()
      .catch(onError)
      .then(() => receipts ? checkReceipts(pool, notifier) : null)
      .then(c => { if (c?.checked) onResult(c); })
      .catch(onError)
      .finally(() => { running = false; });
  }, intervalMs);
  timer.unref();
  return () => clearInterval(timer);
}
