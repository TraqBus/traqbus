// Messages from the school to parents (ADR 0018, 0019): sent now or at a set time. Who gets one is
// fixed when the office writes it.
import type { PoolClient } from 'pg';
import { readBody } from '../trips/http.ts';
import { TripProblem } from '../trips/postgres.ts';
import type { SchoolActor } from '../trips/trip.ts';
import { isUuid } from '../trips/validation.ts';
import { bad, missing, need, office, optionalId, path, pick, TODAY, transaction, type Row } from './input.ts';

const TARGETS = ['all', 'route', 'vehicle', 'student'];
const MESSAGE_KINDS = ['general', 'emergency', 'route_change', 'holiday'];
const SCHEDULE_DAYS = 60;

// The guardians a message goes to. A bus means the children on its usual route and on its trips today.
const RECIPIENTS: Record<string, string> = {
  all: 'SELECT user_id AS g FROM school_members WHERE school_id = $1 AND role = \'guardian\' AND $2::text IS NULL',
  student: 'SELECT guardian_id AS g FROM guardian_links WHERE school_id = $1 AND student_id = $2',
  route: `SELECT g.guardian_id AS g FROM student_stops ss JOIN guardian_links g ON (g.school_id, g.student_id) = (ss.school_id, ss.student_id)
    WHERE ss.school_id = $1 AND ss.route_id = $2`,
  vehicle: `SELECT g.guardian_id AS g FROM guardian_links g WHERE g.school_id = $1 AND (
    EXISTS (SELECT 1 FROM vehicles v JOIN student_stops ss ON (ss.school_id, ss.route_id) = (v.school_id, v.route_id)
      WHERE v.school_id = $1 AND v.id = $2 AND ss.student_id = g.student_id)
    OR EXISTS (SELECT 1 FROM trips t JOIN trip_students ts ON (ts.school_id, ts.trip_id) = (t.school_id, t.id)
      WHERE t.school_id = $1 AND t.vehicle_id = $2 AND t.status <> 'cancelled' AND t.service_date = ${TODAY} AND ts.student_id = g.student_id))`,
};
const TARGET_LABEL: Record<string, string> = {
  route: 'SELECT name AS label FROM routes WHERE school_id = $1 AND id = $2 AND archived_at IS NULL',
  vehicle: 'SELECT registration AS label FROM vehicles WHERE school_id = $1 AND id = $2',
  student: 'SELECT coalesce(name, roster_number) AS label FROM students WHERE school_id = $1 AND id = $2',
};

type Message = { id: string; kind: string; body: string; target: string; targetId: string | null; sendAt?: Date | null };

// Writes the message, its recipients and its push in the caller's transaction. The id comes from the
// sender, so a retry after a lost answer does not message everyone twice. Returns how many parents
// get it, or null when nobody would (then nothing is written).
export async function announce(db: PoolClient, actor: SchoolActor, { id, kind, body, target, targetId, sendAt = null }: Message): Promise<number | null> {
  const { rows: [old] } = await db.query<{ same: boolean; n: number }>(`SELECT (kind, body, target, target_id, send_at) IS NOT DISTINCT FROM ($3::text, $4::text, $5::text, $6::text, $7::timestamptz) AS same,
    (SELECT count(*)::int FROM announcement_recipients WHERE school_id = $1 AND announcement_id = $2) AS n FROM announcements WHERE school_id = $1 AND id = $2`,
    [actor.schoolId, id, kind, body, target, targetId, sendAt]);
  if (old) {
    if (!old.same) throw new TripProblem(409, 'A different message was already sent with this id');
    return old.n;
  }
  if (sendAt && !(sendAt.getTime() > Date.now() && sendAt.getTime() < Date.now() + SCHEDULE_DAYS * 86_400_000)) bad(`Choose a time in the next ${SCHEDULE_DAYS} days`);
  const label = targetId === null ? null : (await db.query<{ label: string }>(TARGET_LABEL[target], [actor.schoolId, targetId])).rows[0]?.label;
  if (label === undefined) throw new TripProblem(422, 'That route, bus or student is not in this school');
  const { rows } = await db.query<{ g: string }>(`SELECT DISTINCT x.g FROM (${RECIPIENTS[target]}) x JOIN school_members m
    ON m.school_id = $1 AND m.user_id = x.g AND m.role = 'guardian' AND m.revoked_at IS NULL`, [actor.schoolId, targetId]);
  if (!rows.length) return null;
  await db.query(`INSERT INTO announcements (school_id, id, kind, body, target, target_id, target_label, created_by, send_at)
    VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)`, [actor.schoolId, id, kind, body, target, targetId, label, actor.userId, sendAt]);
  await db.query('INSERT INTO announcement_recipients (school_id, announcement_id, guardian_id) SELECT $1, $2, unnest($3::text[])', [actor.schoolId, id, rows.map(r => r.g)]);
  await db.query(`INSERT INTO notification_outbox (school_id, kind, dedupe_key, payload, not_before) VALUES ($1, 'announcement', $2, $3, $4)`,
    [actor.schoolId, 'announcement:' + id, { announcementId: id, messageKind: kind }, sendAt]);
  return rows.length;
}

export const MESSAGES: Row[] = [
  // A parent reads the ones sent to them, once their time has come; the office sees all of them.
  ['GET', path('announcements'), ['dispatcher', 'guardian'], async ({ pool, actor }) => ({ announcements: (await pool.query(
    actor.role === 'dispatcher'
      ? `SELECT a.id, a.kind, a.body, a.target, a.target_label AS "targetLabel", a.created_at AS "createdAt", a.send_at AS "sendAt",
           (SELECT count(*)::int FROM announcement_recipients r WHERE (r.school_id, r.announcement_id) = (a.school_id, a.id)) AS recipients
         FROM announcements a WHERE a.school_id = $1 ORDER BY a.created_at DESC LIMIT 100`
      : `SELECT a.id, a.kind, a.body, coalesce(a.send_at, a.created_at) AS "createdAt" FROM announcements a
         JOIN announcement_recipients r ON (r.school_id, r.announcement_id) = (a.school_id, a.id)
         WHERE a.school_id = $1 AND r.guardian_id = $2
           -- A message about one child is only for those still linked to the child.
           AND (a.target <> 'student' OR EXISTS (SELECT 1 FROM guardian_links g WHERE (g.school_id, g.student_id, g.guardian_id) = (a.school_id, a.target_id, $2)))
           AND coalesce(a.send_at, a.created_at) BETWEEN now() - interval '90 days' AND now() ORDER BY 4 DESC LIMIT 30`,
    actor.role === 'dispatcher' ? [actor.schoolId] : [actor.schoolId, actor.userId])).rows })],
  ['POST', path('announcements'), office, async ({ pool, actor, request }) => {
    const b = await readBody(request);
    const { id } = b;
    if (!isUuid(id)) return bad('id must be a UUID');
    const kind = pick(b.kind, MESSAGE_KINDS, 'Kind'), body = need(b.body, 'Message', 500), target = pick(b.target, TARGETS, 'Target');
    const targetId = target === 'all' ? null : optionalId(b.targetId, 'target') ?? bad('Choose who to send it to');
    const sendAt = b.sendAt === undefined || b.sendAt === null ? null : new Date(typeof b.sendAt === 'string' ? b.sendAt : NaN);
    if (sendAt && Number.isNaN(sendAt.getTime())) bad('sendAt must be a date and time');
    return transaction(pool, async db => {
      await db.query('SELECT pg_advisory_xact_lock(hashtext($1))', ['announcement:' + id]);
      const recipients = await announce(db, actor, { id, kind, body, target, targetId, sendAt });
      if (recipients === null) throw new TripProblem(422, 'No parent with access would get this message');
      return { id, recipients };
    });
  }],
  // Taking back one whose time has not come. Its push then finds no recipients.
  ['DELETE', path('announcements/:id'), office, async ({ pool, actor, id }) => !isUuid(id) ? missing() : transaction(pool, async db => {
    const { rows: [found] } = await db.query<{ waiting: boolean }>('SELECT coalesce(send_at > now(), false) AS waiting FROM announcements WHERE school_id = $1 AND id = $2 FOR UPDATE', [actor.schoolId, id]);
    if (!found) return missing();
    if (!found.waiting) throw new TripProblem(409, 'This message was already sent');
    await db.query('DELETE FROM announcement_recipients WHERE school_id = $1 AND announcement_id = $2', [actor.schoolId, id]);
    await db.query('DELETE FROM announcements WHERE school_id = $1 AND id = $2', [actor.schoolId, id]);
    return { deleted: true };
  })],
];
