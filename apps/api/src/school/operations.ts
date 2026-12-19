// School operations (ADR 0018): the records and messages around a trip. Each endpoint is one row
// of the table at the end: method, path, the roles allowed, and what it does. The wrapper signs
// the person in, checks the role and turns a TripProblem into its status, so a row cannot forget to.
// Every query is scoped by the school the signed-in person is acting in.
import { randomUUID } from 'node:crypto';
import type { Pool, PoolClient } from 'pg';
import type { Authenticate } from '../auth.ts';
import { readBody, respond } from '../trips/http.ts';
import { TripProblem } from '../trips/postgres.ts';
import type { SchoolActor } from '../trips/trip.ts';
import { isId, isUuid } from '../trips/validation.ts';
import { bad, day, line, missing, mobile, need, office, optionalId, path, pick, text, TODAY, transaction, type Row } from './input.ts';
import { MESSAGES } from './messages.ts';
import { PLANNING } from './planning.ts';
import { report } from './reports.ts';

export const FILE_BYTES = 2_097_152;
// Base64 is a third larger, plus the JSON around it.
export const FILE_BODY_LIMIT = 2_900_000;
const CATEGORIES = ['late', 'driving', 'behaviour', 'bus', 'app', 'stop_change', 'other'];
const CHECKS = ['brakes', 'tyres', 'lights', 'doors', 'first_aid', 'extinguisher'];
// Parent pushes a school may turn off (ADR 0019). Cancelled, late, changed and lost-signal pushes always go.
const OPTIONAL_PUSHES = ['trip_started', 'trip_ended', 'student_boarded', 'student_dropped', 'student_absent'];
const ISSUES = ['breakdown', 'tyre', 'brakes', 'accident', 'other'];
const MAGIC: Record<string, string> = { 'application/pdf': '25504446', 'image/jpeg': 'ffd8ff', 'image/png': '89504e470d0a1a0a' };
// A parent may send this many complaints a day, and attach this many photos to one.
const COMPLAINTS_A_DAY = 10, PHOTOS = 3, PAPERS = 30;
// Photos live in the same database as tracking, so one person can add only so many in a day.
const PHOTOS_A_DAY = 10, ISSUES_A_DAY = 20;
const CHANGED = 'An earlier version of this was already sent';

const SCHOOL = `SELECT name, address, phone, emergency_phone AS "emergencyPhone", session_name AS "sessionName",
  to_char(session_start, 'YYYY-MM-DD') AS "sessionStart", to_char(session_end, 'YYYY-MM-DD') AS "sessionEnd", push_off AS "pushOff" FROM schools WHERE id = $1`;
const STAFF = `SELECT id, kind, name, phone, emergency_name AS "emergencyName", emergency_phone AS "emergencyPhone",
  vehicle_id AS "vehicleId", user_id AS "userId", active FROM staff`;
const FILE = `SELECT id, owner_kind AS "ownerKind", owner_id AS "ownerId", label, content_type AS "contentType",
  octet_length(bytes) AS size, uploaded_at AS "uploadedAt" FROM files`;
const STOPS = `(SELECT coalesce(json_agg(json_build_object('id', rs.id, 'name', rs.name, 'time', to_char(rs.planned_time, 'HH24:MI'),
  'lat', rs.latitude, 'lng', rs.longitude, 'skipped', stop_on(rs.school_id, rs.route_id, rs.id, ${TODAY}) IS DISTINCT FROM rs.id) ORDER BY rs.position), '[]') FROM route_stops rs WHERE rs.school_id = r.school_id AND rs.route_id = r.id)`;
// The office sees who wrote: their name if known, otherwise the phone their invite was sent to.
const COMPLAINT = `SELECT c.id, c.category, c.body, c.status, c.response, c.created_at AS "createdAt", c.first_response_at AS "firstResponseAt",
  c.resolved_at AS "resolvedAt", c.student_id AS "studentId", s.name AS "studentName", s.roster_number AS "rosterNumber",
  coalesce((SELECT m.display_name FROM school_members m WHERE (m.school_id, m.user_id, m.role) = (c.school_id, c.guardian_id, 'guardian')),
    (SELECT i.phone FROM invitations i WHERE i.school_id = c.school_id AND i.claimed_by = c.guardian_id AND i.role = 'guardian' ORDER BY i.claimed_at DESC LIMIT 1)) AS parent,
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

const ROWS: Row[] = [
  ['GET', path('school'), office, async ({ pool, actor }) => (await pool.query(SCHOOL, [actor.schoolId])).rows[0]],
  ['PUT', path('school'), office, async ({ pool, actor, request }) => {
    const b = await readBody(request);
    const start = day(b.sessionStart, 'Session start'), end = day(b.sessionEnd, 'Session end');
    if (start && end && end <= start) bad('Session end must be after its start');
    const off = b.pushOff ?? null; // left out: unchanged
    if (off !== null && (!Array.isArray(off) || !off.every(k => OPTIONAL_PUSHES.includes(k as string)))) bad('These notifications cannot be turned off');
    // The notification switches save on their own, also before the school has given its name.
    if (off !== null && Object.keys(b).length === 1) {
      await pool.query('UPDATE schools SET push_off = $2 WHERE id = $1', [actor.schoolId, off]);
      return (await pool.query(SCHOOL, [actor.schoolId])).rows[0];
    }
    await pool.query(`UPDATE schools SET name = $2, address = $3, phone = $4, emergency_phone = $5, session_name = $6, session_start = $7, session_end = $8, push_off = coalesce($9::text[], push_off) WHERE id = $1`,
      [actor.schoolId, need(b.name, 'School name', 120), text(b.address, 'Address', 300), line(b.phone, 'School phone'),
        line(b.emergencyPhone, 'Emergency phone'), text(b.sessionName, 'Session', 40), start, end, off]);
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
      if (actor.role !== 'dispatcher') {
        await db.query('SELECT pg_advisory_xact_lock(hashtext($1))', [`photos:${actor.schoolId}:${actor.userId}`]);
        const { rows: [today] } = await db.query<{ n: number }>("SELECT count(*)::int AS n FROM files WHERE school_id = $1 AND uploaded_by = $2 AND uploaded_at > now() - interval '1 day'", [actor.schoolId, actor.userId]);
        if (today.n >= PHOTOS_A_DAY) throw new TripProblem(429, 'Too many photos today');
      }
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
      const { rows: [seen] } = await db.query<{ n: number; same: boolean | null }>(`SELECT count(*) FILTER (WHERE guardian_id = $2 AND created_at > now() - interval '1 day')::int AS n,
        bool_or((guardian_id, category, body, student_id) IS NOT DISTINCT FROM ($2, $4::text, $5::text, $6::text)) FILTER (WHERE id = $3) AS same FROM complaints WHERE school_id = $1`, [actor.schoolId, actor.userId, id, category, body, studentId]);
      if (seen.same === null) {
        if (seen.n >= COMPLAINTS_A_DAY) throw new TripProblem(429, 'Too many complaints today. Please call the school.');
        if (studentId && !(await db.query('SELECT 1 FROM guardian_links WHERE school_id = $1 AND student_id = $2 AND guardian_id = $3', [actor.schoolId, studentId, actor.userId])).rowCount) missing();
        await db.query('INSERT INTO complaints (school_id, id, guardian_id, student_id, category, body) VALUES ($1, $2, $3, $4, $5, $6)', [actor.schoolId, id, actor.userId, studentId, category, body]);
      } else if (!seen.same) throw new TripProblem(409, CHANGED);
      return { complaint: (await db.query(`${COMPLAINT} WHERE c.school_id = $1 AND c.id = $2`, [actor.schoolId, id])).rows[0] };
    });
  }],
  ['PUT', path('complaints/:id'), office, async ({ pool, actor, id, request }) => {
    const b = await readBody(request);
    const status = pick(b.status, ['open', 'in_progress', 'resolved'], 'Status'), reply = text(b.response, 'Reply', 1000);
    if (!isUuid(id)) return missing();
    return transaction(pool, async db => {
      const { rows: [was] } = await db.query<{ guardian_id: string; status: string; response: string | null }>(
        'SELECT guardian_id, status, response FROM complaints WHERE school_id = $1 AND id = $2 FOR UPDATE', [actor.schoolId, id]);
      if (!was) missing();
      const response = b.response === undefined ? was.response : reply; // left out: unchanged
      await db.query(`UPDATE complaints SET status = $3, response = $4, responded_by = $5,
          first_response_at = coalesce(first_response_at, CASE WHEN $3 <> 'open' OR $4::text IS NOT NULL THEN now() END),
          resolved_at = CASE WHEN $3 = 'resolved' THEN coalesce(resolved_at, now()) END WHERE school_id = $1 AND id = $2`,
        [actor.schoolId, id, status, response, actor.userId]);
      const replied = !!response && was.response !== response;
      if (was.status !== status || replied) {
        await db.query(`INSERT INTO notification_outbox (school_id, kind, dedupe_key, payload) VALUES ($1, 'complaint_update', $2, $3)`,
          [actor.schoolId, `complaint:${id}:${randomUUID()}`, { complaintId: id, guardianId: was.guardian_id, replied }]);
      }
      return { complaint: (await db.query(`${COMPLAINT} WHERE c.school_id = $1 AND c.id = $2`, [actor.schoolId, id])).rows[0] };
    });
  }],

  // The crew's day: checked in or not, who to call, and the stops of each of today's trips.
  ['GET', path('duty'), ['crew'], async ({ pool, actor }) => {
    const [school, checkin, trips] = await Promise.all([
      pool.query('SELECT name, phone, emergency_phone AS "emergencyPhone" FROM schools WHERE id = $1', [actor.schoolId]),
      pool.query<{ at: Date; faults: string[] | null }>(`SELECT at, faults FROM crew_checkins WHERE school_id = $1 AND user_id = $2 AND service_date = ${TODAY}`, [actor.schoolId, actor.userId]),
      pool.query(`SELECT t.id AS "tripId", ${STOPS} AS stops,
          ARRAY(SELECT c.note FROM route_changes c WHERE c.school_id = t.school_id AND c.route_id = t.route_id AND c.cancelled_at IS NULL AND ${TODAY} BETWEEN c.from_date AND c.to_date ORDER BY c.created_at) AS notes,
          -- Parents said these children will not ride today. Only the crew's own mark counts as absent.
          ARRAY(SELECT coalesce(s.name || coalesce(' (' || s.class || ')', ''), s.roster_number) FROM student_absences a JOIN trip_students ts ON (ts.school_id, ts.student_id) = (a.school_id, a.student_id)
            JOIN students s ON (s.school_id, s.id) = (a.school_id, a.student_id)
            WHERE ts.school_id = t.school_id AND ts.trip_id = t.id AND a.day = ${TODAY}) AS "notRiding"
        FROM trips t LEFT JOIN routes r ON (r.school_id, r.id) = (t.school_id, t.route_id)
        WHERE t.school_id = $1 AND t.crew_id = $2 AND t.service_date = ${TODAY}`, [actor.schoolId, actor.userId]),
    ]);
    return { school: school.rows[0], checkedInAt: checkin.rows[0]?.at ?? null, faults: checkin.rows[0]?.faults ?? null, trips: trips.rows };
  }],
  // Checking in, with what the crew found wrong on the bus (an empty list: all fine).
  ['POST', path('duty'), ['crew'], async ({ pool, actor, request }) => {
    const { faults = null } = request.body ? await readBody(request) : {};
    if (faults !== null && (!Array.isArray(faults) || !faults.every(f => CHECKS.includes(f as string)))) bad('faults must be a list of: ' + CHECKS.join(', '));
    const { rows: [row] } = await pool.query<{ at: Date; faults: string[] | null }>(`INSERT INTO crew_checkins (school_id, user_id, service_date, faults) VALUES ($1, $2, ${TODAY}, $3)
      ON CONFLICT (school_id, user_id, service_date) DO UPDATE SET faults = coalesce(EXCLUDED.faults, crew_checkins.faults) RETURNING at, faults`, [actor.schoolId, actor.userId, faults]);
    return { checkedInAt: row.at, faults: row.faults };
  }],

  ['POST', path('issues'), ['crew'], async ({ pool, actor, request }) => {
    const b = await readBody(request);
    const category = pick(b.category, ISSUES, 'Category'), note = text(b.note, 'Note', 500);
    if (!isUuid(b.id) || !isUuid(b.tripId)) return bad('id and tripId must be UUIDs');
    const { rows: [seen] } = await pool.query<{ n: number }>("SELECT count(*)::int AS n FROM vehicle_issues WHERE school_id = $1 AND reported_by = $2 AND created_at > now() - interval '1 day' AND id <> $3", [actor.schoolId, actor.userId, b.id]);
    if (seen.n >= ISSUES_A_DAY) throw new TripProblem(429, 'Too many reports today. Please call the school.');
    await pool.query(`INSERT INTO vehicle_issues (school_id, id, trip_id, vehicle_id, reported_by, category, note)
      SELECT school_id, $4, id, vehicle_id, crew_id, $5, $6 FROM trips WHERE school_id = $1 AND id = $2 AND crew_id = $3
      ON CONFLICT DO NOTHING`, [actor.schoolId, b.tripId, actor.userId, b.id, category, note]);
    const { rows: [issue] } = await pool.query(`${ISSUE} WHERE i.school_id = $1 AND i.id = $2 AND i.reported_by = $3`, [actor.schoolId, b.id, actor.userId]);
    if (issue && (issue.category !== category || issue.note !== note || issue.tripId !== b.tripId)) throw new TripProblem(409, CHANGED);
    return issue ? { issue } : missing();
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
      pool.query(`SELECT c.user_id AS "userId", coalesce(m.display_name, c.user_id) AS name, c.at, c.faults FROM crew_checkins c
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
      pool.query(`SELECT r.id AS "routeId", r.name, stop_on(ss.school_id, ss.route_id, ss.stop_id, ${TODAY}) AS "stopId", ${STOPS} AS stops,
          ARRAY(SELECT json_build_object('note', c.note, 'from', c.from_date, 'to', c.to_date) FROM route_changes c WHERE c.school_id = r.school_id AND c.route_id = r.id
            AND c.cancelled_at IS NULL AND c.to_date >= ${TODAY} ORDER BY c.from_date, c.created_at) AS changes,
          (SELECT string_agg(v.registration, ', ' ORDER BY v.registration) FROM vehicles v WHERE v.school_id = r.school_id AND v.route_id = r.id AND v.active) AS registration
        FROM student_stops ss JOIN routes r ON (r.school_id, r.id) = (ss.school_id, ss.route_id) AND r.archived_at IS NULL
        WHERE ss.school_id = $1 AND ss.student_id = $2 ORDER BY r.name`, [actor.schoolId, studentId]),
    ]);
    return { school: school.rows[0], routes: routes.rows };
  }],

  ['GET', path('reports/:id'), office, ({ pool, actor, id, query }) => report(pool, actor.schoolId, id, query.get('from'), query.get('to'))],
  ...MESSAGES, ...PLANNING,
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
