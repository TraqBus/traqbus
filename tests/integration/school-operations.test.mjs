import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { test } from 'node:test';
import { fixtureAuthenticate } from '../../apps/api/src/auth.ts';
import { evaluateTrips } from '../../apps/api/src/eta/evaluator.ts';
import { fleetStore } from '../../apps/api/src/devices/fleet.ts';
import { incidentHttp, incidentStore } from '../../apps/api/src/incidents/incidents.ts';
import { dispatchDue } from '../../apps/api/src/notifications/outbox.ts';
import { isOperations, operationsHttp } from '../../apps/api/src/school/operations.ts';
import { postgresTrips } from '../../apps/api/src/trips/postgres.ts';
import { runtimeSchema } from '../helpers/runtime-schema.mjs';

const PNG = Buffer.from('89504e470d0a1a0a00000000', 'hex').toString('base64');

test('school operations: records, files, messages, complaints, duty, issues, SOS, live and reports', async t => {
  const { setup, pool } = await runtimeSchema(t);
  const trip = randomUUID(), phoneTrip = randomUUID();
  await setup.query(`INSERT INTO schools (id) VALUES ('s1'), ('s2');
    INSERT INTO school_members (school_id, user_id, role, display_name) VALUES ('s1','disp','dispatcher',NULL), ('s1','crew','crew','Ramesh'), ('s1','crew2','crew','Sunita'),
      ('s1','mum','guardian',NULL), ('s1','dad','guardian',NULL), ('s1','other','guardian',NULL), ('s2','disp2','dispatcher',NULL), ('s2','mum2','guardian',NULL);
    INSERT INTO students (school_id, id, roster_number, name, class) VALUES ('s1','a','1','Asha','6-A'), ('s1','b','2',NULL,NULL), ('s2','z','9',NULL,NULL);
    INSERT INTO guardian_links (school_id, student_id, guardian_id) VALUES ('s1','a','mum'), ('s1','a','dad'), ('s1','b','other'), ('s2','z','mum2');
    INSERT INTO vehicles (school_id, id, registration) VALUES ('s1','bus','HR26A1'), ('s2','bus','HR26A1');
    INSERT INTO routes (school_id, id, name) VALUES ('s1','r','Park Gate');
    INSERT INTO route_stops (school_id, route_id, id, position, name, latitude, longitude, planned_time) VALUES ('s1','r','p1',0,'Park Gate',28.60,77.20,'07:20'), ('s1','r','p2',1,'School',28.65,77.20,NULL);
    INSERT INTO student_stops (school_id, route_id, student_id, stop_id) VALUES ('s1','r','a','p1');
    INSERT INTO push_tokens (token, user_id, platform) VALUES ('t-mum','mum','android'), ('t-other','other','android')`);
  const store = postgresTrips(pool);
  const disp = { schoolId: 's1', userId: 'disp', role: 'dispatcher' };
  const today = new Date(Date.now() + 5.5 * 3600_000).toISOString().slice(0, 10);
  await store.publish(disp, trip, 'crew', ['a', 'b'], today, { locationSource: 'phone', vehicleId: 'bus', routeId: 'r', plannedStart: '00:01' });
  await store.publish(disp, phoneTrip, 'crew2', ['b'], today);

  const handler = operationsHttp(pool, fixtureAuthenticate(pool), error => { throw error; });
  const sos = incidentHttp(incidentStore(pool), fixtureAuthenticate(pool), error => { throw error; });
  const as = (user, role, school = 's1', via = handler) => async (method, path, body) => {
    const res = await via(new Request('http://x/v1/' + path, { method, body: body && JSON.stringify(body),
      headers: { 'x-test-user': user, 'x-test-school': school, 'x-test-role': role } }));
    const type = res.headers.get('content-type') ?? '';
    return { status: res.status, headers: res.headers, body: type.includes('json') ? await res.json() : Buffer.from(await res.arrayBuffer()) };
  };
  const office = as('disp', 'dispatcher'), office2 = as('disp2', 'dispatcher', 's2'), mum = as('mum', 'guardian'), dad = as('dad', 'guardian'),
    other = as('other', 'guardian'), crew = as('crew', 'crew'), crew2 = as('crew2', 'crew');

  // Every path is closed to the roles that have no business there.
  assert.equal(isOperations('/v1/students'), false, 'the roster list stays with the trip routes');
  for (const p of ['school', 'staff', 'live', 'reports/trips', 'students/a', 'files']) {
    assert.equal((await mum('GET', p)).status, 403, p);
    assert.equal((await crew('GET', p)).status, 403, p);
  }
  for (const p of ['complaints', 'announcements', 'transport?studentId=a']) assert.equal((await crew('GET', p)).status, 403, p);
  assert.equal((await office('PATCH', 'school')).status, 405);

  // School profile and staff.
  assert.equal((await office('PUT', 'school', { name: ' ' })).status, 400);
  assert.equal((await office('PUT', 'school', { name: 'DPS', sessionStart: '2026-04-01', sessionEnd: '2026-03-01' })).status, 400);
  const school = { name: 'DPS', address: 'Sector 4', phone: '0124 400-1234', emergencyPhone: '98765 43210', sessionName: '2026-27', sessionStart: '2026-04-01', sessionEnd: '2027-03-31' };
  assert.deepEqual((await office('PUT', 'school', school)).body, { ...school, pushOff: [], phone: '01244001234', emergencyPhone: '9876543210' });
  assert.equal((await office2('GET', 'school')).body.name, null, 'the other school is untouched');
  const ramesh = { kind: 'driver', name: 'Ramesh', phone: '9876543210', emergencyName: 'Wife', emergencyPhone: '9876543211', vehicleId: 'bus', userId: 'crew' };
  assert.deepEqual((await office('PUT', 'staff/d1', ramesh)).body.staff, { id: 'd1', ...ramesh, phone: '+919876543210', emergencyPhone: '+919876543211', active: true });
  assert.equal((await office('PUT', 'staff/d2', { ...ramesh, name: 'X' })).status, 409, 'one record per sign-in');
  assert.equal((await office('PUT', 'staff/d2', { kind: 'driver', name: 'X', userId: 'mum' })).status, 422, 'a parent is not a driver');
  assert.equal((await office('PUT', 'staff/d2', { kind: 'driver', name: 'X', phone: '123' })).status, 400);
  assert.equal((await office2('GET', 'staff')).body.staff.length, 0);

  // Students: added, corrected, phones replaced. Another school's student of the same id is separate.
  assert.equal((await office('PUT', 'students/new1', { rosterNumber: '2', name: 'Dup', phones: [] })).status, 409);
  assert.equal((await office('PUT', 'students/new1', { name: 'No roll', phones: [] })).status, 400);
  assert.deepEqual((await office('PUT', 'students/new1', { rosterNumber: '3', name: 'Ravi', class: '7-B', phones: ['9876543212', '', '9876543212'] })).body.student,
    { studentId: 'new1', rosterNumber: '3', name: 'Ravi', class: '7-B', phones: ['+919876543212'] });
  assert.deepEqual((await office('PUT', 'students/new1', { rosterNumber: '99', name: 'Ravi K', class: null, phones: [] })).body.student,
    { studentId: 'new1', rosterNumber: '3', name: 'Ravi K', class: null, phones: [] }, 'the roll number is set once');
  assert.equal((await office2('GET', 'students/new1')).status, 404);

  // Files: the type must match the bytes; only the owner's people can add, list, open or delete.
  const file = { ownerKind: 'vehicle', ownerId: 'bus', label: 'permit.png', contentType: 'image/png', data: PNG };
  assert.equal((await office('POST', 'files', { ...file, contentType: 'application/pdf' })).status, 400);
  assert.equal((await office('POST', 'files', { ...file, contentType: 'text/html' })).status, 400);
  assert.equal((await office('POST', 'files', { ...file, ownerId: 'nobus' })).status, 404);
  assert.equal((await mum('POST', 'files', file)).status, 404);
  const saved = (await office('POST', 'files', file)).body.file;
  const opened = await office('GET', 'files/' + saved.id);
  assert.equal(opened.body.toString('base64'), PNG);
  assert.equal(opened.headers.get('content-disposition'), 'attachment');
  assert.equal(opened.headers.get('x-content-type-options'), 'nosniff');
  assert.equal((await office2('GET', 'files/' + saved.id)).status, 404);
  assert.equal((await mum('GET', 'files/' + saved.id)).status, 404);
  assert.deepEqual((await office('GET', 'files?ownerKind=vehicle&ownerId=bus')).body.files.map(f => f.label), ['permit.png']);
  assert.equal((await office2('DELETE', 'files/' + saved.id)).status, 404);
  assert.equal((await office('DELETE', 'files/' + saved.id)).status, 200);

  // Messages reach exactly the parents named, once, and the push does not carry the words.
  const message = { id: randomUUID(), kind: 'route_change', body: 'Asha: use the back gate', target: 'route', targetId: 'r' };
  assert.deepEqual((await office('POST', 'announcements', message)).body, { id: message.id, recipients: 2 });
  assert.deepEqual((await office('POST', 'announcements', message)).body, { id: message.id, recipients: 2 }, 'a retry sends nothing new');
  assert.equal((await office('POST', 'announcements', { ...message, body: 'changed' })).status, 409);
  assert.equal((await office('POST', 'announcements', { ...message, id: randomUUID(), targetId: 'nope' })).status, 422);
  assert.equal((await office('POST', 'announcements', { ...message, id: randomUUID(), target: 'student', targetId: 'new1' })).status, 422, 'nobody would get it');
  assert.equal((await office('POST', 'announcements', { ...message, id: randomUUID(), target: 'all', targetId: undefined })).body.recipients, 3);
  assert.equal((await office('POST', 'announcements', { ...message, id: randomUUID(), target: 'vehicle', targetId: 'bus' })).body.recipients, 3, 'everyone on the bus today');
  assert.equal((await mum('GET', 'announcements')).body.announcements.length, 3);
  assert.equal((await other('GET', 'announcements')).body.announcements.length, 2, 'not on the route');
  assert.equal((await as('mum2', 'guardian', 's2')('GET', 'announcements')).body.announcements.length, 0);
  const pushes = [];
  await dispatchDue(pool, { send: async list => { pushes.push(...list); return list.map(() => ({ ok: true })); } });
  assert.equal(pushes.filter(p => p.to === 't-mum').length, 3);
  assert.equal(pushes.filter(p => p.to === 't-other').length, 2);
  assert.ok(pushes.every(p => p.title === 'Your bus route has changed' && !JSON.stringify(p).includes('gate')));

  // Complaints: the parent's own, answered by the office, with a photo only while it is open.
  const complaint = { id: randomUUID(), category: 'driving', body: 'Too fast near the market', studentId: 'a' };
  assert.equal((await mum('POST', 'complaints', { ...complaint, studentId: 'b' })).status, 404, 'not their child');
  assert.equal((await office('POST', 'complaints', complaint)).status, 403);
  assert.equal((await mum('POST', 'complaints', complaint)).body.complaint.status, 'open');
  await mum('POST', 'complaints', complaint);
  assert.equal((await mum('GET', 'complaints')).body.complaints.length, 1, 'a retry is not a second complaint');
  assert.equal((await dad('GET', 'complaints')).body.complaints.length, 0, 'private to the parent who wrote it');
  assert.equal((await dad('POST', 'complaints', complaint)).status, 409);
  const photo = { ...file, ownerKind: 'complaint', ownerId: complaint.id };
  assert.equal((await dad('POST', 'files', photo)).status, 404);
  const pic = (await mum('POST', 'files', photo)).body.file;
  assert.equal((await dad('GET', 'files/' + pic.id)).status, 404);
  assert.equal((await office('GET', 'files/' + pic.id)).status, 200);
  assert.equal((await office('DELETE', 'files/' + pic.id)).status, 404, 'evidence stays');
  const answered = (await office('PUT', 'complaints/' + complaint.id, { status: 'resolved', response: 'We spoke to the driver' })).body.complaint;
  assert.ok(answered.firstResponseAt && answered.resolvedAt);
  assert.equal((await mum('POST', 'files', photo)).status, 404, 'closed');
  assert.equal((await office2('PUT', 'complaints/' + complaint.id, { status: 'open' })).status, 404);
  pushes.length = 0;
  await dispatchDue(pool, { send: async list => { pushes.push(...list); return list.map(() => ({ ok: true })); } });
  assert.deepEqual(pushes.map(p => [p.to, p.title]), [['t-mum', 'The school replied to your complaint']]);

  // The parent's and the crew's view of the route.
  await setup.query("UPDATE vehicles SET route_id = 'r' WHERE school_id = 's1'");
  const transport = (await mum('GET', 'transport?studentId=a')).body;
  assert.equal(transport.school.emergencyPhone, '9876543210');
  assert.deepEqual(transport.routes.map(r => [r.name, r.stopId, r.registration, r.stops.map(s => [s.name, s.time])]), [['Park Gate', 'p1', 'HR26A1', [['Park Gate', '07:20'], ['School', null]]]]);
  assert.equal((await mum('GET', 'transport?studentId=b')).status, 404);
  assert.equal((await crew('GET', 'duty')).body.checkedInAt, null);
  const first = (await crew('POST', 'duty')).body.checkedInAt;
  assert.equal((await crew('POST', 'duty')).body.checkedInAt, first, 'the first time stands');
  assert.deepEqual((await crew('GET', 'duty')).body.trips.map(x => [x.tripId, x.stops.length]), [[trip, 2]]);

  // Bus issues and SOS, on the crew member's own trip only.
  const issue = { id: randomUUID(), tripId: trip, category: 'tyre', note: 'Front left' };
  assert.equal((await crew2('POST', 'issues', issue)).status, 404);
  assert.equal((await crew('POST', 'issues', issue)).body.issue.registration, 'HR26A1');
  assert.equal((await crew('POST', 'issues', issue)).status, 200, 'a retry is the same issue');
  const alarm = as('crew', 'crew', 's1', sos), alarm2 = as('crew2', 'crew', 's1', sos), desk = as('disp', 'dispatcher', 's1', sos);
  assert.equal((await alarm('POST', 'incidents', { tripId: trip })).status, 409, 'not running');
  const { captureSession } = await store.transition({ schoolId: 's1', userId: 'crew', role: 'crew' }, trip, { action: 'start' });
  await store.transition({ schoolId: 's1', userId: 'crew2', role: 'crew' }, phoneTrip, { action: 'start' });
  assert.equal((await alarm2('POST', 'incidents', { tripId: trip })).status, 409, 'not their trip');
  assert.equal((await as('mum', 'guardian', 's1', sos)('POST', 'incidents', { tripId: trip })).status, 403);
  assert.equal((await alarm('POST', 'incidents', { tripId: trip, latitude: 28.6, longitude: 77.2 })).body.incident.presses, 1);
  assert.equal((await alarm('POST', 'incidents', { tripId: trip, latitude: 'x' })).body.incident.presses, 2, 'pressed again joins, and a bad position never blocks it');
  assert.equal((await alarm2('POST', 'incidents', { tripId: phoneTrip })).status, 201, 'a trip with no bus');
  assert.deepEqual((await desk('GET', 'incidents')).body.incidents.map(i => [i.registration, i.fromCrew, i.presses, i.latitude]).sort(), [['HR26A1', true, 2, 28.6], ['bus', true, 1, null]]);

  // Live: both running trips, one with a position. Then an alert that opens, keeps its worst and closes.
  const crewActor = { schoolId: 's1', userId: 'crew', role: 'crew' };
  await setup.query("UPDATE trips SET started_at = now() - interval '10 minutes' WHERE id = $1", [trip]);
  let seq = 0;
  const now = Date.now();
  const fixes = async (list) => { for (const [lat, lng, ago] of list) await setup.query(
    'INSERT INTO location_fixes (school_id, trip_id, sequence, latitude, longitude, captured_at) VALUES ($1,$2,$3,$4,$5,$6)', ['s1', trip, ++seq, lat, lng, now - ago * 1000]); };
  await fixes([[28.61, 77.20, 300]]);
  await evaluateTrips(pool, e => { throw e; });
  await fixes(Array.from({ length: 14 }, (_, i) => [28.62, 77.23, 130 - i * 10]));
  await evaluateTrips(pool, e => { throw e; });
  const live = (await office('GET', 'live')).body;
  assert.equal(live.buses.length, 2);
  assert.deepEqual(live.buses.filter(b => b.lat !== null).map(b => [b.routeName, b.registration, b.crewName, b.fresh, b.lng]), [['Park Gate', 'HR26A1', 'Ramesh', true, 77.23]]);
  assert.deepEqual(live.alerts.map(a => a.kind), ['off_route']);
  assert.deepEqual([live.issues.length, live.onDuty.map(d => d.name)], [1, ['Ramesh']]);
  assert.equal((await office2('GET', 'live')).body.buses.length, 0);
  await fixes([[28.62, 77.20, -1]]);
  await evaluateTrips(pool, e => { throw e; });
  assert.deepEqual((await office('GET', 'live')).body.alerts, [], 'back on the route');
  assert.equal((await office('POST', `issues/${issue.id}/resolve`)).body.issue.resolvedAt !== null, true);

  // Reports.
  await setup.query(`INSERT INTO attendance_events (school_id, trip_id, student_id, kind, recorded_at, recorded_by, client_event_id) VALUES ('s1','${trip}','a','boarded',${now},'crew','${randomUUID()}')`);
  await store.transition(crewActor, trip, { action: 'end', captureSession, finalSequence: seq });
  const range = `?from=${today}&to=${today}`;
  for (const kind of ['trips', 'delays', 'attendance', 'missed', 'issues', 'complaints', 'routes']) {
    const r = await office('GET', `reports/${kind}${range}`);
    assert.equal(r.status, 200, kind);
    assert.equal((await office2('GET', `reports/${kind}${range}`)).body.rows.length, 0, kind + ' is school-scoped');
    assert.ok(r.body.rows.length > 0, kind);
  }
  const trips = (await office('GET', 'reports/trips' + range)).body.rows;
  assert.deepEqual(trips.filter(r => r.route).map(r => [r.bus, r.crew, r.status, r.planned, r.students, r.boarded, r.absent]), [['HR26A1', 'Ramesh', 'completed', '00:01', 2, 1, 0]]);
  assert.deepEqual((await office('GET', 'reports/missed' + range)).body.rows.map(r => [r.roll, r.mark]), [['2', 'unmarked']]);
  assert.deepEqual((await office('GET', 'reports/issues' + range)).body.rows.map(r => r.kind).sort(), ['alert.off_route', 'issue.tyre']);
  assert.equal((await office('GET', 'reports/constructor' + range)).status, 404);
  assert.equal((await office('GET', 'reports/trips?from=2026-01-01&to=2026-12-31')).status, 400, 'at most 92 days');

  // A bus out of use cannot go on a new trip.
  await setup.query("UPDATE vehicles SET active = false WHERE school_id = 's1'");
  await assert.rejects(store.publish(disp, randomUUID(), 'crew', ['a'], today, { locationSource: 'phone', vehicleId: 'bus' }), { status: 422 });
});

test('retries that changed, daily limits, alerts that end, and report numbers', async t => {
  const { setup, pool } = await runtimeSchema(t);
  const today = new Date(Date.now() + 5.5 * 3600_000).toISOString().slice(0, 10);
  const [late, never, cancelled, parked] = [randomUUID(), randomUUID(), randomUUID(), randomUUID()];
  await setup.query(`INSERT INTO schools (id) VALUES ('s1');
    INSERT INTO school_members (school_id, user_id, role, display_name) VALUES ('s1','disp','dispatcher',NULL), ('s1','crew','crew','Ramesh'), ('s1','mum','guardian',NULL);
    INSERT INTO students (school_id, id, roster_number, name) VALUES ('s1','a','1','Asha');
    INSERT INTO guardian_links (school_id, student_id, guardian_id) VALUES ('s1','a','mum');
    INSERT INTO invitations (school_id, id, role, student_id, phone, code_hash, created_by, expires_at, claimed_at, claimed_by) VALUES ('s1','${randomUUID()}','guardian','a','+919876543210','${'0'.repeat(64)}','disp',now() + interval '1 day',now(),'mum');
    INSERT INTO push_tokens (token, user_id, platform) VALUES ('t-mum','mum','android');
    INSERT INTO routes (school_id, id, name) VALUES ('s1','r','Park Gate'), ('s1','old','Old');
    UPDATE routes SET archived_at = now() WHERE id = 'old';
    INSERT INTO route_stops (school_id, route_id, id, position, name, latitude, longitude) VALUES ('s1','r','p1',0,'Gate',28.60,77.20), ('s1','r','p2',1,'School',28.65,77.20);
    INSERT INTO vehicles (school_id, id, registration) VALUES ('s1','bus','HR26A1');
    INSERT INTO tracking_devices (id, school_id, vehicle_id, kind, secret_sha256) VALUES ('gps-1','s1','bus','other',repeat('0', 64))`).catch(e => { throw new Error(e.message + ' ' + (e.detail ?? ''), { cause: e }); });
  const handler = operationsHttp(pool, fixtureAuthenticate(pool), error => { throw error; });
  const as = (user, role) => async (method, path, body) => {
    const res = await handler(new Request('http://x/v1/' + path, { method, body: body && JSON.stringify(body), headers: { 'x-test-user': user, 'x-test-school': 's1', 'x-test-role': role } }));
    return { status: res.status, body: await res.json() };
  };
  const office = as('disp', 'dispatcher'), mum = as('mum', 'guardian'), crew = as('crew', 'crew');
  const disp = { schoolId: 's1', userId: 'disp', role: 'dispatcher' };

  // An edited retry is refused, never dropped in silence; the office sees who wrote.
  const c = { id: randomUUID(), category: 'late', body: 'Bus was late', studentId: 'a' };
  assert.equal((await mum('POST', 'complaints', c)).status, 200);
  assert.equal((await mum('POST', 'complaints', c)).status, 200);
  assert.equal((await mum('POST', 'complaints', { ...c, body: 'Driver hit a car' })).status, 409);
  assert.equal((await office('GET', 'complaints')).body.complaints[0].parent, '+919876543210');
  const titles = async () => { const out = []; await dispatchDue(pool, { send: async m => { out.push(...m); return m.map(() => ({ ok: true })); } }); return out.map(m => m.title); };
  await office('PUT', 'complaints/' + c.id, { status: 'open', response: 'We are sorry' });
  assert.deepEqual(await titles(), ['The school replied to your complaint']);
  assert.equal((await office('PUT', 'complaints/' + c.id, { status: 'resolved' })).body.complaint.response, 'We are sorry', 'a status change keeps the reply');
  assert.deepEqual(await titles(), ['There is an update on your complaint']);

  // Photos and reports have a daily limit per person.
  await setup.query(`INSERT INTO files (school_id, id, owner_kind, owner_id, label, content_type, bytes, uploaded_by)
    SELECT 's1', gen_random_uuid(), 'complaint', gen_random_uuid()::text, 'x', 'image/png', '\\x89504e47', 'mum' FROM generate_series(1, 10)`);
  const open = { ...c, id: randomUUID() };
  await mum('POST', 'complaints', open);
  assert.equal((await mum('POST', 'files', { ownerKind: 'complaint', ownerId: open.id, label: 'p.png', contentType: 'image/png', data: PNG })).status, 429);

  // A message about a child is hidden once the parent is no longer linked to that child.
  await office('POST', 'announcements', { id: randomUUID(), kind: 'general', body: 'Asha forgot her bag', target: 'student', targetId: 'a' });
  assert.equal((await mum('GET', 'announcements')).body.announcements.length, 1);
  await setup.query("DELETE FROM guardian_links WHERE guardian_id = 'mum'");
  assert.equal((await mum('GET', 'announcements')).body.announcements.length, 0);

  // A refused bus change leaves nothing half saved.
  const fleet = fleetStore(pool);
  await assert.rejects(fleet.putVehicle(disp, 'bus', 'HR99Z9', { routeId: 'old' }), { status: 422 });
  await assert.rejects(fleet.putVehicle(disp, 'new', 'HR88Z8', { routeId: 'nope' }), { status: 422 });
  await fleet.putVehicle(disp, 'bus', 'HR26A1', { capacity: 40, routeId: 'r' });
  await fleet.putVehicle(disp, 'bus', 'HR26A2');
  assert.deepEqual((await setup.query('SELECT registration, capacity, route_id, active FROM vehicles')).rows, [{ registration: 'HR26A2', capacity: 40, route_id: 'r', active: true }]);

  // Only a trip that started and had a planned time counts towards late and on time.
  const trip = (id, status, planned, started, vehicle = null) => setup.query(`INSERT INTO trips (school_id, id, service_date, crew_id, status, location_source, route_id, planned_start, started_at, vehicle_id, capture_session, final_sequence, cancelled_at, cancelled_by, cancel_reason)
    VALUES ('s1', $1, $2, 'crew', $3, $4, 'r', $5, $6, $7, $8, CASE WHEN $3 = 'completed' THEN 0 END, CASE WHEN $3 = 'cancelled' THEN now() END, CASE WHEN $3 = 'cancelled' THEN 'disp' END, CASE WHEN $3 = 'cancelled' THEN 'weather' END)`, [id, today, status, vehicle ? 'device' : 'phone', planned, started, vehicle, started ? randomUUID() : null]);
  await trip(late, 'completed', '00:00', new Date(Date.parse(today + 'T00:30:00+05:30')));
  await trip(never, 'scheduled', '00:00', null);
  await trip(cancelled, 'cancelled', '00:00', null);
  const { rows: [numbers] } = (await office('GET', `reports/routes?from=${today}&to=${today}`)).body;
  assert.deepEqual([numbers.trips, numbers.onTimePercent, numbers.averageLate], [3, 0, 30]);
  assert.deepEqual((await office('GET', `reports/delays?from=${today}&to=${today}`)).body.rows.map(r => r.lateStart), [30]);

  // A bus parked with its tracker on is not "standing still" the moment its trip starts; a fast
  // tracker still shows a real long stop; and the alert ends with the trip.
  const now = Date.now();
  await trip(parked, 'active', null, new Date(now - 5000), 'bus');
  await setup.query(`INSERT INTO vehicle_positions (school_id, vehicle_id, device_id, latitude, longitude, captured_at)
    SELECT 's1', 'bus', 'gps-1', 28.62, 77.2, $1::bigint - s * 1000 FROM generate_series(0, 690) s`, [now]);
  await evaluateTrips(pool, e => { throw e; });
  const alerts = async () => (await setup.query('SELECT kind, closed_at IS NULL AS open FROM trip_alerts')).rows;
  assert.deepEqual(await alerts(), []);
  await setup.query("UPDATE trips SET started_at = now() - interval '20 minutes' WHERE id = $1", [parked]);
  await setup.query('DELETE FROM trip_progress');
  await evaluateTrips(pool, e => { throw e; });
  assert.deepEqual(await alerts(), [{ kind: 'long_stop', open: true }]);
  await setup.query("UPDATE trips SET status = 'completed', final_sequence = 0, ended_at = now() WHERE id = $1", [parked]);
  await evaluateTrips(pool, e => { throw e; });
  assert.deepEqual(await alerts(), [{ kind: 'long_stop', open: false }]);
});
