// School operations (ADR 0018): the records and messages around a trip. Each endpoint is one row
// of the table at the end: method, path, the roles allowed, and what it does. The wrapper signs
// the person in, checks the role and turns a TripProblem into its status, so a row cannot forget to.
// Every query is scoped by the school the signed-in person is acting in.
import { randomUUID } from 'node:crypto';
import type { Pool, PoolClient } from 'pg';
import type { Authenticate } from '../auth.ts';
import { normalizePhone } from '../roster/plan.ts';
import { readBody, respond } from '../trips/http.ts';
import { TripProblem } from '../trips/postgres.ts';
import type { SchoolActor } from '../trips/trip.ts';
import { isId, isServiceDate, isUuid } from '../trips/validation.ts';
import { report } from './reports.ts';

export const FILE_BYTES = 2_097_152;
// Base64 is a third larger, plus the JSON around it.
export const FILE_BODY_LIMIT = 2_900_000;
const CATEGORIES = ['late', 'driving', 'behaviour', 'bus', 'app', 'other'];
const ISSUES = ['breakdown', 'tyre', 'brakes', 'accident', 'other'];
const TARGETS = ['all', 'route', 'vehicle', 'student'];
const MESSAGE_KINDS = ['general', 'emergency', 'route_change'];
const MAGIC: Record<string, string> = { 'application/pdf': '25504446', 'image/jpeg': 'ffd8ff', 'image/png': '89504e470d0a1a0a' };
// A parent may send this many complaints a day, and attach this many photos to one.
const COMPLAINTS_A_DAY = 10, PHOTOS = 3, PAPERS = 30;
const TODAY = "(now() AT TIME ZONE 'Asia/Kolkata')::date";

type Body = Record<string, unknown>;
function bad(message: string): never { throw new TripProblem(400, message); }
const missing = (): never => { throw new TripProblem(404, 'Not found'); };
// Trimmed text, or null when empty. Newlines are kept only where a paragraph makes sense.
function text(value: unknown, label: string, max: number): string | null {
  if (value === undefined || value === null) return null;
  if (typeof value !== 'string' || value.length > max || /[\u0000-\u0008\u000b-\u001f\u007f]/u.test(value.replaceAll('\r\n', '\n'))) return bad(`${label} must be text of at most ${max} characters`);
  return value.trim() || null;
}
const need = (value: unknown, label: string, max: number) => text(value, label, max) ?? bad(`${label} is required`);
function pick(value: unknown, options: string[], label: string): string {
  return typeof value === 'string' && options.includes(value) ? value : bad(`${label} must be one of: ${options.join(', ')}`);
}
function mobile(value: unknown, label: string): string | null {
  const raw = text(value, label, 20);
  return raw === null ? null : normalizePhone(raw) ?? bad(`${label} must be a 10-digit Indian mobile number`);
}
// A school line can be a landline or a short number, so only its shape is checked.
function line(value: unknown, label: string): string | null {
  const raw = text(value, label, 24)?.replace(/[\s\-().]/g, '') ?? null;
  return raw === null || /^\+?\d{3,15}$/.test(raw) ? raw : bad(`${label} must be a phone number`);
}
function day(value: unknown, label: string): string | null {
  if (value === undefined || value === null || value === '') return null;
  return isServiceDate(value) ? value : bad(`${label} must be a date (YYYY-MM-DD)`);
}
const optionalId = (value: unknown, label: string): string | null =>
  value === undefined || value === null || value === '' ? null : isId(value) ? value : bad(`Invalid ${label}`);

async function transaction<T>(pool: Pool, work: (client: PoolClient) => Promise<T>): Promise<T> {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const value = await work(client);
    await client.query('COMMIT');
    return value;
  } catch (error) {
    await client.query('ROLLBACK').catch(() => {});
    throw error;
  } finally {
    client.release();
  }
}

const SCHOOL = `SELECT name, address, phone, emergency_phone AS "emergencyPhone", session_name AS "sessionName",
  to_char(session_start, 'YYYY-MM-DD') AS "sessionStart", to_char(session_end, 'YYYY-MM-DD') AS "sessionEnd" FROM schools WHERE id = $1`;
const STAFF = `SELECT id, kind, name, phone, emergency_name AS "emergencyName", emergency_phone AS "emergencyPhone",
  vehicle_id AS "vehicleId", user_id AS "userId", active FROM staff`;
const FILE = `SELECT id, owner_kind AS "ownerKind", owner_id AS "ownerId", label, content_type AS "contentType",
  octet_length(bytes) AS size, uploaded_at AS "uploadedAt" FROM files`;
const STOPS = `(SELECT coalesce(json_agg(json_build_object('id', rs.id, 'name', rs.name, 'time', to_char(rs.planned_time, 'HH24:MI'),
  'lat', rs.latitude, 'lng', rs.longitude) ORDER BY rs.position), '[]') FROM route_stops rs WHERE rs.school_id = r.school_id AND rs.route_id = r.id)`;
const COMPLAINT = `SELECT c.id, c.category, c.body, c.status, c.response, c.created_at AS "createdAt", c.first_response_at AS "firstResponseAt",
  c.resolved_at AS "resolvedAt", c.student_id AS "studentId", s.name AS "studentName", s.roster_number AS "rosterNumber",
  (SELECT coalesce(json_agg(json_build_object('id', f.id, 'label', f.label) ORDER BY f.uploaded_at), '[]') FROM files f
    WHERE f.school_id = c.school_id AND f.owner_kind = 'complaint' AND f.owner_id = c.id::text) AS files
  FROM complaints c LEFT JOIN students s ON (s.school_id, s.id) = (c.school_id, c.student_id)`;
const ISSUE = `SELECT i.id, i.trip_id AS "tripId", v.registration, r.name AS "routeName", m.display_name AS "reportedBy", i.category, i.note,
  i.created_at AS "createdAt", i.resolved_at AS "resolvedAt",
  (SELECT coalesce(json_agg(json_build_object('id', f.id, 'label', f.label) ORDER BY f.uploaded_at), '[]') FROM files f
    WHERE f.school_id = i.school_id AND f.owner_kind = 'issue' AND f.owner_id = i.id::text) AS files
  FROM vehicle_issues i JOIN trips t ON (t.school_id, t.id) = (i.school_id, i.trip_id)
  LEFT JOIN vehicles v ON (v.school_id, v.id) = (i.school_id, i.vehicle_id)
  LEFT JOIN routes r ON (r.school_id, r.id) = (t.school_id, t.route_id)
  LEFT JOIN school_members m ON (m.school_id, m.user_id, m.role) = (i.school_id, i.reported_by, 'crew')`;

// Who may attach to, list and open the files of an owner. The office owns bus and staff papers; a
// parent attaches to their own unresolved complaint and a crew member to their own open issue.
async function mayUseFiles(db: Pool | PoolClient, actor: SchoolActor, kind: string, ownerId: string, write: boolean): Promise<boolean> {
  const s = actor.schoolId;
  const found = async (sql: string, args: unknown[]) => ((await db.query(sql, args)).rowCount ?? 0) > 0;
  if (actor.role === 'dispatcher') {
    if (kind === 'vehicle') return found('SELECT 1 FROM vehicles WHERE school_id = $1 AND id = $2', [s, ownerId]);
    if (kind === 'staff') return found('SELECT 1 FROM staff WHERE school_id = $1 AND id = $2', [s, ownerId]);
    return !write;
  }
  if (kind === 'complaint' && actor.role === 'guardian') {
    return found(`SELECT 1 FROM complaints WHERE school_id = $1 AND id::text = $2 AND guardian_id = $3 AND ($4 = false OR status <> 'resolved')`, [s, ownerId, actor.userId, write]);
  }
  if (kind === 'issue' && actor.role === 'crew') {
    return found('SELECT 1 FROM vehicle_issues WHERE school_id = $1 AND id::text = $2 AND reported_by = $3 AND ($4 = false OR resolved_at IS NULL)', [s, ownerId, actor.userId, write]);
  }
  return false;
}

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

type Call = { pool: Pool; actor: SchoolActor; id: string; request: Request; query: URLSearchParams };
type Row = [method: string, path: RegExp, roles: SchoolActor['role'][], run: (c: Call) => Promise<unknown>];
const office: SchoolActor['role'][] = ['dispatcher'];
const ID = '([A-Za-z0-9_-]{1,100})';
const path = (p: string) => new RegExp(`^/v1/${p.replace(':id', ID)}$`);

const ROWS: Row[] = [
  ['GET', path('school'), office, async ({ pool, actor }) => (await pool.query(SCHOOL, [actor.schoolId])).rows[0]],
  ['PUT', path('school'), office, async ({ pool, actor, request }) => {
    const b = await readBody(request);
    const start = day(b.sessionStart, 'Session start'), end = day(b.sessionEnd, 'Session end');
    if (start && end && end <= start) bad('Session end must be after its start');
    await pool.query(`UPDATE schools SET name = $2, address = $3, phone = $4, emergency_phone = $5, session_name = $6, session_start = $7, session_end = $8 WHERE id = $1`,
      [actor.schoolId, need(b.name, 'School name', 120), text(b.address, 'Address', 300), line(b.phone, 'School phone'),
        line(b.emergencyPhone, 'Emergency phone'), text(b.sessionName, 'Session', 40), start, end]);
    return (await pool.query(SCHOOL, [actor.schoolId])).rows[0];
  }],

  ['GET', path('staff'), office, async ({ pool, actor }) =>
    ({ staff: (await pool.query(`${STAFF} WHERE school_id = $1 ORDER BY active DESC, name, id LIMIT 1000`, [actor.schoolId])).rows })],
  ['PUT', path('staff/:id'), office, async ({ pool, actor, id, request }) => {
    const b = await readBody(request);
    const active = b.active ?? true;
    if (typeof active !== 'boolean') bad('active must be true or false');
    try {
      await pool.query(
        `INSERT INTO staff (school_id, id, kind, name, phone, emergency_name, emergency_phone, vehicle_id, user_id, active)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)
         ON CONFLICT (school_id, id) DO UPDATE SET kind = EXCLUDED.kind, name = EXCLUDED.name, phone = EXCLUDED.phone,
           emergency_name = EXCLUDED.emergency_name, emergency_phone = EXCLUDED.emergency_phone, vehicle_id = EXCLUDED.vehicle_id,
           user_id = EXCLUDED.user_id, active = EXCLUDED.active, updated_at = now()`,
        [actor.schoolId, id, pick(b.kind, ['driver', 'conductor'], 'Kind'), need(b.name, 'Name', 80), mobile(b.phone, 'Phone'),
          text(b.emergencyName, 'Emergency contact', 80), mobile(b.emergencyPhone, 'Emergency phone'),
          optionalId(b.vehicleId, 'bus'), optionalId(b.userId, 'sign-in'), active]);
    } catch (error) {
      const code = (error as { code?: string }).code;
      if (code === '23505') throw new TripProblem(409, 'This sign-in already belongs to another staff record');
      if (code === '23503') throw new TripProblem(422, 'The bus or sign-in is not in this school');
      throw error;
    }
    return { staff: (await pool.query(`${STAFF} WHERE school_id = $1 AND id = $2`, [actor.schoolId, id])).rows[0] };
  }],

  ['GET', path('students/:id'), office, async ({ pool, actor, id }) => await student(pool, actor.schoolId, id) ?? missing()],
  // Adds a student or corrects one. The roll number is how the roster import finds a student, so it
  // is set once; the same lock as the import keeps the two from crossing.
  ['PUT', path('students/:id'), office, async ({ pool, actor, id, request }) => {
    const b = await readBody(request);
    const name = text(b.name, 'Name', 100), cls = text(b.class, 'Class', 20);
    if (!Array.isArray(b.phones) || b.phones.length > 10) bad('Give at most 2 parent phone numbers');
    const phones = [...new Set((b.phones as unknown[]).map(p => mobile(p, 'Parent phone')).filter(p => p !== null))];
    if (phones.length > 2) bad('Give at most 2 parent phone numbers');
    await transaction(pool, async db => {
      await db.query('SELECT pg_advisory_xact_lock(hashtext($1))', ['roster-import:' + actor.schoolId]);
      const updated = await db.query('UPDATE students SET name = $3, class = $4 WHERE school_id = $1 AND id = $2', [actor.schoolId, id, name, cls]);
      if (!updated.rowCount) {
        const added = await db.query('INSERT INTO students (school_id, id, roster_number, name, class) VALUES ($1, $2, $3, $4, $5) ON CONFLICT DO NOTHING',
          [actor.schoolId, id, need(b.rosterNumber, 'Roll number', 40), name, cls]);
        if (!added.rowCount) throw new TripProblem(409, 'Another student already has this roll number');
      }
      await db.query('DELETE FROM guardian_contacts WHERE school_id = $1 AND student_id = $2 AND NOT (phone = ANY($3::text[]))', [actor.schoolId, id, phones]);
      await db.query('INSERT INTO guardian_contacts (school_id, student_id, phone) SELECT $1, $2, unnest($3::text[]) ON CONFLICT DO NOTHING', [actor.schoolId, id, phones]);
    });
    return student(pool, actor.schoolId, id);
  }],

  ['GET', path('files'), office, async ({ pool, actor, query }) => {
    const kind = pick(query.get('ownerKind'), ['vehicle', 'staff'], 'ownerKind');
    return { files: (await pool.query(`${FILE} WHERE school_id = $1 AND owner_kind = $2 AND owner_id = $3 ORDER BY uploaded_at DESC LIMIT 100`,
      [actor.schoolId, kind, query.get('ownerId') ?? ''])).rows };
  }],
  ['POST', path('files'), ['dispatcher', 'guardian', 'crew'], async ({ pool, actor, request }) => {
    const b = await readBody(request, FILE_BODY_LIMIT);
    const kind = pick(b.ownerKind, ['vehicle', 'staff', 'complaint', 'issue'], 'ownerKind');
    const type = pick(b.contentType, Object.keys(MAGIC), 'contentType');
    const label = need(b.label, 'File name', 120);
    if (typeof b.data !== 'string' || !isId(b.ownerId)) return bad('Send ownerId and the file as base64 in data');
    const bytes = Buffer.from(b.data, 'base64');
    if (!bytes.length || bytes.length > FILE_BYTES) throw new TripProblem(413, 'A file can be at most 2 MB');
    // The first bytes must match the type, so a page or a program cannot be stored as a photo.
    if (!bytes.toString('hex', 0, 8).startsWith(MAGIC[type])) bad('This is not a PDF, JPEG or PNG file');
    const ownerId = b.ownerId;
    return transaction(pool, async db => {
      await db.query('SELECT pg_advisory_xact_lock(hashtext($1))', [`files:${actor.schoolId}:${kind}:${ownerId}`]);
      if (!await mayUseFiles(db, actor, kind, ownerId, true)) missing();
      const { rows: [{ n }] } = await db.query<{ n: number }>('SELECT count(*)::int AS n FROM files WHERE school_id = $1 AND owner_kind = $2 AND owner_id = $3', [actor.schoolId, kind, ownerId]);
      if (n >= (actor.role === 'dispatcher' ? PAPERS : PHOTOS)) throw new TripProblem(409, 'No more files can be added here');
      const id = randomUUID();
      await db.query(`INSERT INTO files (school_id, id, owner_kind, owner_id, label, content_type, bytes, uploaded_by) VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`,
        [actor.schoolId, id, kind, ownerId, label, type, bytes, actor.userId]);
      return { file: (await db.query(`${FILE} WHERE school_id = $1 AND id = $2`, [actor.schoolId, id])).rows[0] };
    });
  }],
  ['GET', path('files/:id'), ['dispatcher', 'guardian', 'crew'], async ({ pool, actor, id }) => {
    const { rows: [file] } = isUuid(id) ? await pool.query<{ owner_kind: string; owner_id: string; content_type: string; bytes: Buffer }>(
      'SELECT owner_kind, owner_id, content_type, bytes FROM files WHERE school_id = $1 AND id = $2', [actor.schoolId, id]) : { rows: [] };
    if (!file || !await mayUseFiles(pool, actor, file.owner_kind, file.owner_id, false)) return missing();
    return new Response(new Uint8Array(file.bytes), { headers: { 'content-type': file.content_type, 'content-disposition': 'attachment',
      'x-content-type-options': 'nosniff', 'cache-control': 'no-store' } });
  }],
  // Only bus and staff papers: a photo sent with a complaint or an issue stays with it.
  ['DELETE', path('files/:id'), office, async ({ pool, actor, id }) => {
    const gone = isUuid(id) && (await pool.query("DELETE FROM files WHERE school_id = $1 AND id = $2 AND owner_kind IN ('vehicle', 'staff')", [actor.schoolId, id])).rowCount;
    return gone ? { deleted: true } : missing();
  }],

  // Messages. A parent reads the ones sent to them; the office sees them all with how many they reached.
  ['GET', path('announcements'), ['dispatcher', 'guardian'], async ({ pool, actor }) => ({ announcements: (await pool.query(
    actor.role === 'dispatcher'
      ? `SELECT a.id, a.kind, a.body, a.target, a.target_label AS "targetLabel", a.created_at AS "createdAt",
           (SELECT count(*)::int FROM announcement_recipients r WHERE (r.school_id, r.announcement_id) = (a.school_id, a.id)) AS recipients
         FROM announcements a WHERE a.school_id = $1 ORDER BY a.created_at DESC LIMIT 100`
      : `SELECT a.id, a.kind, a.body, a.created_at AS "createdAt" FROM announcements a
         JOIN announcement_recipients r ON (r.school_id, r.announcement_id) = (a.school_id, a.id)
         WHERE a.school_id = $1 AND r.guardian_id = $2 AND a.created_at > now() - interval '90 days' ORDER BY a.created_at DESC LIMIT 30`,
    actor.role === 'dispatcher' ? [actor.schoolId] : [actor.schoolId, actor.userId])).rows })],
  // The id comes from the sender, so a retry after a lost answer does not message everyone twice.
  ['POST', path('announcements'), office, async ({ pool, actor, request }) => {
    const b = await readBody(request);
    const { id } = b;
    if (!isUuid(id)) return bad('id must be a UUID');
    const kind = pick(b.kind, MESSAGE_KINDS, 'Kind'), body = need(b.body, 'Message', 500), target = pick(b.target, TARGETS, 'Target');
    const targetId = target === 'all' ? null : optionalId(b.targetId, 'target') ?? bad('Choose who to send it to');
    return transaction(pool, async db => {
      const label = targetId === null ? null : (await db.query<{ label: string }>(TARGET_LABEL[target], [actor.schoolId, targetId])).rows[0]?.label;
      if (label === undefined) throw new TripProblem(422, 'That route, bus or student is not in this school');
      const made = await db.query(`INSERT INTO announcements (school_id, id, kind, body, target, target_id, target_label, created_by)
        VALUES ($1, $2, $3, $4, $5, $6, $7, $8) ON CONFLICT DO NOTHING`, [actor.schoolId, id, kind, body, target, targetId, label, actor.userId]);
      if (!made.rowCount) {
        const { rows: [old] } = await db.query<{ same: boolean; n: number }>(`SELECT (kind, body, target, target_id) IS NOT DISTINCT FROM ($3::text, $4::text, $5::text, $6::text) AS same,
          (SELECT count(*)::int FROM announcement_recipients WHERE school_id = $1 AND announcement_id = $2) AS n FROM announcements WHERE school_id = $1 AND id = $2`,
          [actor.schoolId, id, kind, body, target, targetId]);
        if (!old?.same) throw new TripProblem(409, 'A different message was already sent with this id');
        return { id, recipients: old.n };
      }
      const sent = await db.query(`INSERT INTO announcement_recipients (school_id, announcement_id, guardian_id)
        SELECT DISTINCT $1, $3::uuid, x.g FROM (${RECIPIENTS[target]}) x JOIN school_members m
          ON m.school_id = $1 AND m.user_id = x.g AND m.role = 'guardian' AND m.revoked_at IS NULL`, [actor.schoolId, targetId, id]);
      if (!sent.rowCount) throw new TripProblem(422, 'No parent with access would get this message');
      await db.query(`INSERT INTO notification_outbox (school_id, kind, dedupe_key, payload) VALUES ($1, 'announcement', $2, $3)`,
        [actor.schoolId, 'announcement:' + id, { announcementId: id, messageKind: kind }]);
      return { id, recipients: sent.rowCount };
    });
  }],

  ['GET', path('complaints'), ['dispatcher', 'guardian'], async ({ pool, actor }) => ({ complaints: (await pool.query(
    `${COMPLAINT} WHERE c.school_id = $1 AND ($2::text IS NULL OR c.guardian_id = $2)
     ORDER BY (c.status = 'resolved'), CASE WHEN c.status = 'resolved' THEN NULL ELSE c.created_at END, c.created_at DESC LIMIT 200`,
    [actor.schoolId, actor.role === 'guardian' ? actor.userId : null])).rows })],
  ['POST', path('complaints'), ['guardian'], async ({ pool, actor, request }) => {
    const b = await readBody(request);
    const category = pick(b.category, CATEGORIES, 'Category'), body = need(b.body, 'Complaint', 1000), studentId = optionalId(b.studentId, 'student');
    const { id } = b;
    if (!isUuid(id)) return bad('id must be a UUID');
    return transaction(pool, async db => {
      await db.query('SELECT pg_advisory_xact_lock(hashtext($1))', [`complaint:${actor.schoolId}:${actor.userId}`]);
      const { rows: [seen] } = await db.query<{ n: number; mine: boolean | null }>(`SELECT count(*) FILTER (WHERE guardian_id = $2 AND created_at > now() - interval '1 day')::int AS n,
        bool_or(guardian_id = $2) FILTER (WHERE id = $3) AS mine FROM complaints WHERE school_id = $1`, [actor.schoolId, actor.userId, id]);
      if (seen.mine === null) {
        if (seen.n >= COMPLAINTS_A_DAY) throw new TripProblem(429, 'Too many complaints today. Please call the school.');
        if (studentId && !(await db.query('SELECT 1 FROM guardian_links WHERE school_id = $1 AND student_id = $2 AND guardian_id = $3', [actor.schoolId, studentId, actor.userId])).rowCount) missing();
        await db.query('INSERT INTO complaints (school_id, id, guardian_id, student_id, category, body) VALUES ($1, $2, $3, $4, $5, $6)', [actor.schoolId, id, actor.userId, studentId, category, body]);
      } else if (!seen.mine) throw new TripProblem(409, 'Send it again');
      return { complaint: (await db.query(`${COMPLAINT} WHERE c.school_id = $1 AND c.id = $2`, [actor.schoolId, id])).rows[0] };
    });
  }],
  ['PUT', path('complaints/:id'), office, async ({ pool, actor, id, request }) => {
    const b = await readBody(request);
    const status = pick(b.status, ['open', 'in_progress', 'resolved'], 'Status'), response = text(b.response, 'Reply', 1000);
    if (!isUuid(id)) return missing();
    return transaction(pool, async db => {
      const { rows: [was] } = await db.query<{ guardian_id: string; status: string; response: string | null }>(
        'SELECT guardian_id, status, response FROM complaints WHERE school_id = $1 AND id = $2 FOR UPDATE', [actor.schoolId, id]);
      if (!was) missing();
      await db.query(`UPDATE complaints SET status = $3, response = $4, responded_by = $5,
          first_response_at = coalesce(first_response_at, CASE WHEN $3 <> 'open' OR $4::text IS NOT NULL THEN now() END),
          resolved_at = CASE WHEN $3 = 'resolved' THEN coalesce(resolved_at, now()) END WHERE school_id = $1 AND id = $2`,
        [actor.schoolId, id, status, response, actor.userId]);
      if (was.status !== status || (response && was.response !== response)) {
        await db.query(`INSERT INTO notification_outbox (school_id, kind, dedupe_key, payload) VALUES ($1, 'complaint_update', $2, $3)`,
          [actor.schoolId, `complaint:${id}:${randomUUID()}`, { complaintId: id, guardianId: was.guardian_id }]);
      }
      return { complaint: (await db.query(`${COMPLAINT} WHERE c.school_id = $1 AND c.id = $2`, [actor.schoolId, id])).rows[0] };
    });
  }],

  // The crew's day: checked in or not, who to call, and the stops of each of today's trips.
  ['GET', path('duty'), ['crew'], async ({ pool, actor }) => {
    const [school, checkin, trips] = await Promise.all([
      pool.query('SELECT name, phone, emergency_phone AS "emergencyPhone" FROM schools WHERE id = $1', [actor.schoolId]),
      pool.query<{ at: Date }>(`SELECT at FROM crew_checkins WHERE school_id = $1 AND user_id = $2 AND service_date = ${TODAY}`, [actor.schoolId, actor.userId]),
      pool.query(`SELECT t.id AS "tripId", ${STOPS} AS stops FROM trips t JOIN routes r ON (r.school_id, r.id) = (t.school_id, t.route_id)
        WHERE t.school_id = $1 AND t.crew_id = $2 AND t.service_date = ${TODAY}`, [actor.schoolId, actor.userId]),
    ]);
    return { school: school.rows[0], checkedInAt: checkin.rows[0]?.at ?? null, trips: trips.rows };
  }],
  ['POST', path('duty'), ['crew'], async ({ pool, actor }) => {
    await pool.query(`INSERT INTO crew_checkins (school_id, user_id, service_date) VALUES ($1, $2, ${TODAY}) ON CONFLICT DO NOTHING`, [actor.schoolId, actor.userId]);
    return { checkedInAt: (await pool.query<{ at: Date }>(`SELECT at FROM crew_checkins WHERE school_id = $1 AND user_id = $2 AND service_date = ${TODAY}`, [actor.schoolId, actor.userId])).rows[0].at };
  }],

  ['POST', path('issues'), ['crew'], async ({ pool, actor, request }) => {
    const b = await readBody(request);
    const category = pick(b.category, ISSUES, 'Category'), note = text(b.note, 'Note', 500);
    if (!isUuid(b.id) || !isUuid(b.tripId)) return bad('id and tripId must be UUIDs');
    const made = await pool.query(`INSERT INTO vehicle_issues (school_id, id, trip_id, vehicle_id, reported_by, category, note)
      SELECT school_id, $4, id, vehicle_id, crew_id, $5, $6 FROM trips WHERE school_id = $1 AND id = $2 AND crew_id = $3
      ON CONFLICT DO NOTHING`, [actor.schoolId, b.tripId, actor.userId, b.id, category, note]);
    const { rows: [issue] } = await pool.query(`${ISSUE} WHERE i.school_id = $1 AND i.id = $2 AND i.reported_by = $3`, [actor.schoolId, b.id, actor.userId]);
    return made.rowCount || issue ? { issue } : missing();
  }],
  ['POST', path('issues/:id/resolve'), office, async ({ pool, actor, id }) => {
    if (!isUuid(id)) return missing();
    await pool.query('UPDATE vehicle_issues SET resolved_at = now(), resolved_by = $3 WHERE school_id = $1 AND id = $2 AND resolved_at IS NULL', [actor.schoolId, id, actor.userId]);
    return { issue: (await pool.query(`${ISSUE} WHERE i.school_id = $1 AND i.id = $2`, [actor.schoolId, id])).rows[0] ?? missing() };
  }],

  // What the office watches: where each running bus is, what looks wrong, and who is on duty.
  ['GET', path('live'), office, async ({ pool, actor }) => {
    const [buses, alerts, issues, onDuty] = await Promise.all([
      pool.query(`SELECT t.id AS "tripId", r.name AS "routeName", v.registration, m.display_name AS "crewName", p.latitude AS lat, p.longitude AS lng,
          p.age_ms::float8 AS "ageMs", coalesce(p.age_ms <= 30000, false) AS fresh
        FROM trips t LEFT JOIN routes r ON (r.school_id, r.id) = (t.school_id, t.route_id)
        LEFT JOIN vehicles v ON (v.school_id, v.id) = (t.school_id, t.vehicle_id)
        LEFT JOIN school_members m ON (m.school_id, m.user_id, m.role) = (t.school_id, t.crew_id, 'crew')
        LEFT JOIN LATERAL (
          (SELECT latitude, longitude, greatest(0, extract(epoch FROM (now() - received_at)) * 1000)::bigint AS age_ms
           FROM location_fixes WHERE t.location_source = 'phone' AND school_id = t.school_id AND trip_id = t.id ORDER BY sequence DESC LIMIT 1)
          UNION ALL
          (SELECT latitude, longitude, greatest(0, (extract(epoch FROM (now() - received_at)) * 1000)::bigint, (extract(epoch FROM now()) * 1000)::bigint - captured_at)
           FROM vehicle_positions WHERE t.location_source = 'device' AND school_id = t.school_id AND vehicle_id = t.vehicle_id
             AND captured_at BETWEEN coalesce((extract(epoch FROM t.started_at) * 1000)::bigint, 0) AND (extract(epoch FROM now()) * 1000)::bigint + 60000
             AND device_id IN (SELECT id FROM tracking_devices WHERE revoked_at IS NULL) ORDER BY captured_at DESC LIMIT 1)
        ) p ON true
        WHERE t.school_id = $1 AND t.status = 'active' ORDER BY r.name NULLS LAST, t.id LIMIT 500`, [actor.schoolId]),
      pool.query(`SELECT a.id::text AS id, a.trip_id AS "tripId", a.kind, a.value, a.latitude AS lat, a.longitude AS lng, a.opened_at AS "openedAt", a.closed_at AS "closedAt",
          r.name AS "routeName", v.registration
        FROM trip_alerts a JOIN trips t ON (t.school_id, t.id) = (a.school_id, a.trip_id)
        LEFT JOIN routes r ON (r.school_id, r.id) = (t.school_id, t.route_id) LEFT JOIN vehicles v ON (v.school_id, v.id) = (t.school_id, t.vehicle_id)
        WHERE a.school_id = $1 AND t.status = 'active' AND a.closed_at IS NULL ORDER BY a.opened_at DESC LIMIT 50`, [actor.schoolId]),
      pool.query(`${ISSUE} WHERE i.school_id = $1 AND i.resolved_at IS NULL ORDER BY i.created_at DESC LIMIT 50`, [actor.schoolId]),
      pool.query(`SELECT c.user_id AS "userId", coalesce(m.display_name, c.user_id) AS name, c.at FROM crew_checkins c
        JOIN school_members m ON (m.school_id, m.user_id, m.role) = (c.school_id, c.user_id, 'crew')
        WHERE c.school_id = $1 AND c.service_date = ${TODAY} ORDER BY c.at`, [actor.schoolId]),
    ]);
    return { buses: buses.rows, alerts: alerts.rows, issues: issues.rows, onDuty: onDuty.rows };
  }],

  // One child's transport: the routes they ride with every stop and time, the usual bus, and who to call.
  ['GET', path('transport'), ['guardian'], async ({ pool, actor, query }) => {
    const studentId = query.get('studentId');
    if (!isId(studentId)) return bad('studentId is required');
    if (!(await pool.query('SELECT 1 FROM guardian_links WHERE school_id = $1 AND student_id = $2 AND guardian_id = $3', [actor.schoolId, studentId, actor.userId])).rowCount) missing();
    const [school, routes] = await Promise.all([
      pool.query('SELECT name, phone, emergency_phone AS "emergencyPhone" FROM schools WHERE id = $1', [actor.schoolId]),
      pool.query(`SELECT r.id AS "routeId", r.name, ss.stop_id AS "stopId", ${STOPS} AS stops,
          (SELECT string_agg(v.registration, ', ' ORDER BY v.registration) FROM vehicles v WHERE v.school_id = r.school_id AND v.route_id = r.id AND v.active) AS registration
        FROM student_stops ss JOIN routes r ON (r.school_id, r.id) = (ss.school_id, ss.route_id) AND r.archived_at IS NULL
        WHERE ss.school_id = $1 AND ss.student_id = $2 ORDER BY r.name`, [actor.schoolId, studentId]),
    ]);
    return { school: school.rows[0], routes: routes.rows };
  }],

  ['GET', path('reports/:id'), office, ({ pool, actor, id, query }) => report(pool, actor.schoolId, id, query.get('from'), query.get('to'))],
];

async function student(pool: Pool, schoolId: string, id: string) {
  const { rows: [found] } = await pool.query(`SELECT id AS "studentId", roster_number AS "rosterNumber", name, class,
    ARRAY(SELECT phone FROM guardian_contacts g WHERE (g.school_id, g.student_id) = (s.school_id, s.id) ORDER BY g.created_at, phone) AS phones
    FROM students s WHERE school_id = $1 AND id = $2`, [schoolId, id]);
  return found ? { student: found } : undefined;
}

export const isOperations = (pathname: string) => ROWS.some(([, p]) => p.test(pathname));

export function operationsHttp(pool: Pool, authenticate: Authenticate, reportError: (error: unknown) => void) {
  return async (request: Request): Promise<Response> => {
    try {
      const actor = await authenticate(request);
      if (!actor) return respond(401, { error: 'Sign-in required' });
      const url = new URL(request.url);
      const rows = ROWS.filter(([, p]) => p.test(url.pathname));
      const row = rows.find(([method]) => method === request.method);
      if (!row) return rows.length ? respond(405, { error: 'Method not allowed' }) : respond(404, { error: 'Not found' });
      const [, pattern, roles, run] = row;
      if (!roles.includes(actor.role)) return respond(403, { error: 'Action not allowed' });
      const result = await run({ pool, actor, id: url.pathname.match(pattern)![1] ?? '', request, query: url.searchParams });
      return result instanceof Response ? result : respond(200, result);
    } catch (error) {
      if (error instanceof TripProblem) return respond(error.status, { error: error.message });
      reportError(error);
      return respond(500, { error: 'Unexpected error' });
    }
  };
}
