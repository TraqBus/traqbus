import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { test } from 'node:test';
import { routeStore } from '../../apps/api/src/routes/routes.ts';
import { fixtureAuthenticate, membershipsFor } from '../../apps/api/src/auth.ts';
import { evaluateTrips } from '../../apps/api/src/eta/evaluator.ts';
import { memberHttp, memberStore } from '../../apps/api/src/members/members.ts';
import { dispatchDue } from '../../apps/api/src/notifications/outbox.ts';
import { officeGate } from '../../apps/api/src/school/office.ts';
import { operationsHttp } from '../../apps/api/src/school/operations.ts';
import { postgresTrips } from '../../apps/api/src/trips/postgres.ts';
import { office as operator } from '../../scripts/office.mjs';
import { runtimeSchema } from '../helpers/runtime-schema.mjs';

test('must-haves: office roles, campuses, route changes, push settings, holidays, absences, schedule, history and lists', async t => {
  const { setup, pool } = await runtimeSchema(t);
  const trip = randomUUID();
  await setup.query(`INSERT INTO schools (id, name) VALUES ('s1', 'North'), ('s2', 'South');
    INSERT INTO school_members (school_id, user_id, role, display_name) VALUES ('s1','disp','dispatcher','Asha'), ('s2','disp2','dispatcher','Other'), ('s1','crew','crew','Ramesh'),
      ('s1','mum','guardian',NULL), ('s1','other','guardian',NULL), ('s2','mum2','guardian',NULL);
    INSERT INTO students (school_id, id, roster_number, name, class) VALUES ('s1','a','1','Asha','6-A'), ('s1','b','2',NULL,NULL), ('s2','z','9',NULL,NULL);
    INSERT INTO guardian_links (school_id, student_id, guardian_id) VALUES ('s1','a','mum'), ('s1','b','other'), ('s2','z','mum2');
    INSERT INTO vehicles (school_id, id, registration, capacity) VALUES ('s1','bus','HR26A1', 40), ('s2','bus','HR26A1', 40);
    INSERT INTO routes (school_id, id, name) VALUES ('s1','r','Park Gate'), ('s2','r','Elsewhere');
    INSERT INTO route_stops (school_id, route_id, id, position, name, latitude, longitude, planned_time) VALUES ('s1','r','p1',0,'Gate',28.60,77.20,'07:20'), ('s1','r','p2',1,'Tank',28.61,77.20,'07:25'), ('s1','r','p3',2,'School',28.65,77.20,NULL);
    INSERT INTO student_stops (school_id, route_id, student_id, stop_id) VALUES ('s1','r','a','p1'), ('s1','r','b','p2');
    INSERT INTO push_tokens (token, user_id, platform) VALUES ('t-mum','mum','android'), ('t-other','other','android')`);
  const store = postgresTrips(pool);
  const today = new Date(Date.now() + 5.5 * 3600_000).toISOString().slice(0, 10);
  const plus = days => new Date(Date.parse(today) + days * 86_400_000).toISOString().slice(0, 10);
  await store.publish({ schoolId: 's1', userId: 'disp', role: 'dispatcher' }, trip, 'crew', ['a', 'b'], today, { locationSource: 'phone', vehicleId: 'bus', routeId: 'r', plannedStart: '00:01' });
  const authenticate = officeGate(fixtureAuthenticate(pool));
  const handler = operationsHttp(pool, authenticate, error => { throw error; });
  const members = memberHttp(memberStore(pool), authenticate, error => { throw error; });
  const as = (user, role, school = 's1', via = handler) => async (method, path, body) => {
    const res = await via(new Request('http://x/v1/' + path, { method, body: body && JSON.stringify(body), headers: { 'x-test-user': user, 'x-test-school': school, 'x-test-role': role } }));
    return { status: res.status, body: await res.json() };
  };
  const office = as('disp', 'dispatcher'), office2 = as('disp2', 'dispatcher', 's2'), mum = as('mum', 'guardian'), other = as('other', 'guardian'), crew = as('crew', 'crew');
  const pushes = async () => { const out = []; await dispatchDue(pool, { send: async m => { out.push(...m); return m.map(() => ({ ok: true })); } }); return out.map(m => `${m.to} ${m.title}`).sort(); };

  // Office accounts: an operator adds them, the plan limits them, and the role decides what they may do.
  await operator(setup, ['campus', 's1', 'essential', 'North', 'Campus']);
  await operator(setup, ['add', 's1', 'watch', 'viewer', 'Principal']);
  await assert.rejects(operator(setup, ['add', 's1', 'third', 'admin', 'Third']), /allows 2/);
  assert.equal((await setup.query("SELECT 1 FROM school_members WHERE user_id = 'third'")).rowCount, 0, 'nothing is left behind');
  await assert.rejects(operator(setup, ['add', 's1', 'disp', 'viewer', 'Asha']), /at least one admin/);
  const watch = as('watch', 'dispatcher');
  assert.deepEqual((await watch('GET', 'office')).body, { you: 'viewer', plan: 'essential', seats: 2, people: [{ you: false, name: 'Asha', officeRole: 'admin' }, { you: true, name: 'Principal', officeRole: 'viewer' }] });
  for (const [method, path] of [['PUT', 'school'], ['POST', 'announcements'], ['POST', 'route-changes'], ['PUT', 'staff/x'], ['DELETE', 'holidays/2026-12-25']]) {
    assert.equal((await watch(method, path, {})).status, 403, `viewer ${method} ${path}`);
  }
  assert.equal((await as('watch', 'dispatcher', 's1', members)('POST', 'members/mum/guardian/remove', { reason: 'x' })).status, 403);
  await operator(setup, ['add', 's1', 'watch', 'transport', 'Principal']);
  assert.equal((await watch('PUT', 'holidays/' + plus(3), { name: 'Founders day' })).status, 200, 'transport staff run the day');
  assert.equal((await watch('PUT', 'school', { name: 'Mine' })).status, 403, 'but not the school settings');
  assert.equal((await as('watch', 'dispatcher', 's1', members)('POST', 'members/mum/guardian/remove', { reason: 'x' })).status, 403);
  assert.equal(await authenticate(new Request('http://x/v1/compliance/settings', { method: 'PUT', headers: { 'x-test-user': 'watch', 'x-test-school': 's1', 'x-test-role': 'dispatcher' } })).catch(e => e.status), 403, 'the speed limit is a school setting');
  await assert.rejects(pool.query("UPDATE school_members SET office_role = 'admin' WHERE user_id = 'watch'"), /permission denied/, 'the API cannot raise a role');
  await assert.rejects(pool.query("UPDATE schools SET plan = 'enterprise'"), /permission denied/);

  // Campuses: one login, two schools; each row comes from that login's own membership.
  assert.deepEqual((await office('GET', 'campuses')).body.campuses.map(c => c.schoolId), ['s1']);
  await operator(setup, ['add', 's2', 'disp', 'admin', 'Asha']);
  const campuses = (await office('GET', 'campuses')).body.campuses;
  assert.deepEqual(campuses.map(c => [c.name, c.toStart]), [['North Campus', 1], ['South', 0]]);
  assert.deepEqual((await membershipsFor(pool, 'disp')).map(m => m.schoolName), ['North Campus', 'South']);
  assert.equal((await office2('GET', 'campuses')).body.campuses.length, 1);

  // A temporary change: the stop closes for the day, its child moves to the next stop, parents are told once.
  const change = { id: randomUUID(), routeId: 'r', stopId: 'p1', useStopId: 'p2', from: today, to: plus(1), note: 'Road closed at the gate.' };
  assert.equal((await office('POST', 'route-changes', { ...change, useStopId: 'p1' })).status, 400);
  assert.equal((await office('POST', 'route-changes', { ...change, to: plus(-1), from: plus(-2) })).status, 400);
  assert.equal((await office('POST', 'route-changes', { ...change, stopId: 'nope' })).status, 422);
  assert.equal((await office2('POST', 'route-changes', change)).status, 422, 'another school has no such stop');
  assert.equal((await office('POST', 'route-changes', change)).body.recipients, 2);
  assert.equal((await office('POST', 'route-changes', change)).body.recipients, 2, 'a retry is the same change');
  assert.equal((await office('POST', 'route-changes', { ...change, to: today })).status, 409, 'an edited retry is not silently dropped');
  assert.equal((await office('GET', 'route-changes')).body.changes.length, 1);
  // No chains: p2 is in use as a replacement, and p1 is closed, so neither may be closed or used.
  for (const bad of [{ stopId: 'p2', useStopId: 'p3' }, { stopId: 'p3', useStopId: 'p1' }]) {
    assert.equal((await office('POST', 'route-changes', { ...change, id: randomUUID(), ...bad })).status, 422);
  }
  const routesOf = routeStore(pool), boss = { schoolId: 's1', userId: 'disp', role: 'dispatcher' };
  await setup.query("DELETE FROM student_stops WHERE stop_id = 'p2'");
  await assert.rejects(routesOf.put(boss, 'r', 'Park Gate', [{ id: 'p1', name: 'Gate', lat: 28.6, lng: 77.2 }, { id: 'p3', name: 'School', lat: 28.65, lng: 77.2 }]), { status: 422 });
  await setup.query("INSERT INTO student_stops (school_id, route_id, student_id, stop_id) VALUES ('s1','r','b','p2')");
  assert.deepEqual(await pushes(), ['t-mum Your bus route has changed', 't-other Your bus route has changed'], 'once each');
  const route = (await mum('GET', 'transport?studentId=a')).body.routes[0];
  assert.deepEqual([route.stopId, route.stops.map(s => s.skipped), route.changes[0].note], ['p2', [true, false, false], change.note]);
  assert.deepEqual((await crew('GET', 'duty')).body.trips[0].notes, [change.note]);
  await store.transition({ schoolId: 's1', userId: 'crew', role: 'crew' }, trip, { action: 'start' });
  await setup.query("UPDATE trips SET started_at = now() - interval '5 minutes' WHERE id = $1", [trip]);
  assert.equal((await store.guardianSnapshot({ schoolId: 's1', userId: 'mum', role: 'guardian' }, trip, 'a')).stop.name, 'Tank', 'the parent sees the stop to use');
  // Coming up to the stop: four readings, 10 s apart, the last one about 110 m short of it.
  for (const [i, lat] of [28.602, 28.604, 28.6065, 28.609].entries()) {
    await pool.query("INSERT INTO location_fixes (school_id, trip_id, sequence, latitude, longitude, captured_at) VALUES ('s1', $1, $2, $3, 77.2, $4)", [trip, i + 1, lat, Date.now() - (3 - i) * 10_000]);
  }
  await evaluateTrips(pool, e => { throw e; });
  // The closed stop gets no time, and the others keep their distance along the whole route.
  const { rows: [progress] } = await setup.query('SELECT etas, along_m FROM trip_progress');
  assert.deepEqual([Object.keys(progress.etas).includes('p1'), Math.round(progress.along_m / 100)], [false, 10]);
  const near = (await setup.query("SELECT payload FROM notification_outbox WHERE kind = 'bus_near'")).rows.map(r => [r.payload.guardianId, r.payload.stopId]).sort();
  assert.deepEqual(near, [['mum', 'p2'], ['other', 'p2']], 'the near alert follows the child to the other stop');
  const sent = await pushes();
  assert.equal(sent.filter(x => x.startsWith('t-mum')).length >= 1, true);
  assert.equal((await office('POST', `route-changes/${change.id}/cancel`, { messageId: randomUUID(), note: 'Back to normal' })).body.recipients, 2);
  assert.equal((await office('POST', `route-changes/${change.id}/cancel`, { messageId: randomUUID(), note: 'Back to normal' })).body.recipients, 0, 'parents are told once');
  assert.equal((await mum('GET', 'transport?studentId=a')).body.routes[0].stopId, 'p1');
  await pushes();

  // Push settings: a kind turned off reaches nobody, and safety kinds cannot be turned off.
  assert.equal((await office('PUT', 'school', { name: 'North', pushOff: ['trip_cancelled'] })).status, 400);
  assert.deepEqual((await office('PUT', 'school', { name: 'North', pushOff: ['trip_started'] })).body.pushOff, ['trip_started']);
  assert.deepEqual((await office('PUT', 'school', { pushOff: ['trip_started'] })).body.name, 'North', 'the switches alone leave the rest');
  assert.deepEqual((await office('PUT', 'school', { name: 'North' })).body.pushOff, ['trip_started'], 'left out: unchanged');
  for (const kind of ['trip_started', 'trip_ended']) await setup.query("INSERT INTO notification_outbox (school_id, trip_id, kind, dedupe_key) VALUES ('s1', $1, $2, $3)", [trip, kind, 'again:' + kind]);
  assert.deepEqual((await pushes()).map(x => x.split(' ')[0]), ['t-mum', 't-other'], 'only the trip that ended');

  // Scheduled messages: kept back until their time, and can be taken back before it.
  const later = { id: randomUUID(), kind: 'holiday', body: 'Closed on Friday', target: 'all', sendAt: new Date(Date.now() + 3_600_000).toISOString() };
  assert.equal((await office('POST', 'announcements', { ...later, sendAt: new Date(Date.now() - 60_000).toISOString() })).status, 400);
  assert.equal((await office('POST', 'announcements', { ...later, sendAt: Date.now() + 3_600_000 })).status, 400, 'never sent at once by mistake');
  assert.equal((await office('POST', 'announcements', later)).body.recipients, 2);
  assert.equal((await office('POST', 'announcements', { ...later, sendAt: undefined })).status, 409, 'a changed time is a changed message');
  assert.deepEqual(await pushes(), []);
  assert.equal((await mum('GET', 'announcements')).body.announcements.some(a => a.id === later.id), false);
  assert.equal((await office2('DELETE', 'announcements/' + later.id)).status, 404);
  const gone = { ...later, id: randomUUID(), body: 'Wrong' };
  await office('POST', 'announcements', gone);
  assert.equal((await office('DELETE', 'announcements/' + gone.id)).status, 200);
  await setup.query("UPDATE notification_outbox SET not_before = now() - interval '1 second' WHERE not_before IS NOT NULL");
  await setup.query("UPDATE announcements SET send_at = now() - interval '1 second' WHERE send_at IS NOT NULL");
  assert.deepEqual(await pushes(), ['t-mum Holiday notice from school', 't-other Holiday notice from school'], 'the one taken back is not sent');
  assert.equal((await mum('GET', 'announcements')).body.announcements.some(a => a.id === later.id), true);
  assert.equal((await office('DELETE', 'announcements/' + later.id)).status, 409);

  // Holidays and absences.
  assert.deepEqual((await mum('GET', 'holidays')).body.holidays, [{ day: plus(3), name: 'Founders day' }]);
  assert.equal((await mum('PUT', 'holidays/' + today, { name: 'x' })).status, 403);
  assert.deepEqual((await office2('GET', 'holidays')).body.holidays, []);
  assert.equal((await mum('PUT', 'absences', { studentId: 'b', day: today, absent: true })).status, 404, 'not their child');
  assert.equal((await mum('PUT', 'absences', { studentId: 'a', day: plus(-1), absent: true })).status, 400);
  assert.equal((await mum('PUT', 'absences', { studentId: 'a', day: today, absent: true })).status, 200);
  assert.deepEqual((await office('GET', 'absences')).body.absences.map(a => a.studentId), ['a']);
  assert.deepEqual((await other('GET', 'absences')).body.absences, []);
  assert.deepEqual((await crew('GET', 'duty')).body.trips[0].notRiding, ['Asha (6-A)']);
  assert.equal((await setup.query('SELECT 1 FROM attendance_events')).rowCount, 0, 'a parent never marks attendance');
  await mum('PUT', 'absences', { studentId: 'a', day: today, absent: false });
  assert.deepEqual((await office('GET', 'absences')).body.absences, []);

  // The crew's vehicle check, maintenance and history.
  assert.equal((await crew('POST', 'duty', { faults: ['wings'] })).status, 400);
  assert.deepEqual((await crew('POST', 'duty', { faults: ['tyres'] })).body.faults, ['tyres']);
  assert.deepEqual((await crew('POST', 'duty')).body.faults, ['tyres'], 'an older app checking in again loses nothing');
  assert.deepEqual((await office('GET', 'live')).body.onDuty[0].faults, ['tyres']);
  const work = { vehicleId: 'bus', dueOn: plus(5), note: 'Oil change', doneOn: null }, workId = randomUUID();
  assert.equal((await office('PUT', 'services/' + workId, { ...work, vehicleId: 'none' })).status, 422);
  assert.deepEqual((await office('PUT', 'services/' + workId, work)).body.service, { id: workId, ...work });
  assert.equal((await office('PUT', 'services/' + workId, { ...work, doneOn: today })).body.service.doneOn, today);
  assert.deepEqual((await office2('GET', 'services')).body.services, []);
  await pool.query("INSERT INTO attendance_events (school_id, trip_id, student_id, kind, recorded_at, recorded_by, client_event_id) VALUES ('s1', $1, 'a', 'boarded', $2, 'crew', $3)", [trip, Date.now(), randomUUID()]);
  const past = (await mum('GET', 'history?studentId=a')).body.trips;
  assert.deepEqual([past.length, past[0].routeName, past[0].registration, typeof past[0].boardedAt, past[0].droppedAt, past[0].absent], [1, 'Park Gate', 'HR26A1', 'number', null, false]);
  assert.equal((await mum('GET', 'history?studentId=b')).status, 404);

  // A stop change request is a complaint of its own kind; the summary counts answers and waits.
  const ask = randomUUID();
  assert.equal((await mum('POST', 'complaints', { id: ask, category: 'stop_change', body: 'From Monday, Tank please', studentId: 'a' })).status, 200);
  await setup.query("UPDATE complaints SET created_at = now() - interval '3 days'");
  assert.deepEqual((await office('GET', `reports/complaintSummary?from=${plus(-10)}&to=${today}`)).body.rows, [{ category: 'category.stop_change', complaints: 1, open: 1, overdue: 1, replyHours: null, resolveHours: null }]);
  const rows = async id => (await office('GET', `reports/${id}?from=${plus(-10)}&to=${today}`)).body.rows;
  assert.deepEqual((await rows('crew')).map(r => [r.crew, r.trips, r.checkIns]), [['Ramesh', 1, 1]]);
  assert.deepEqual((await rows('buses')).map(r => [r.bus, r.seats, r.trips]), [['HR26A1', 40, 0]]);
  assert.deepEqual((await rows('students')).map(r => [r.roll, r.student, r.stop]), [['1', 'Asha', 'Park Gate: Gate'], ['2', null, 'Park Gate: Tank']]);
  assert.equal((await rows('stops')).length, 3);
  assert.equal((await rows('fleet')).length, 1);
  assert.equal((await rows('staff')).length, 0);
  assert.equal((await mum('GET', 'reports/students')).status, 403);

  // Removing a stop removes its change, so the route editor is never blocked by one.
  await office('POST', 'route-changes', { ...change, id: randomUUID(), stopId: 'p3', useStopId: null });
  await setup.query("DELETE FROM route_stops WHERE id = 'p3'");
  assert.equal((await office('GET', 'route-changes')).body.changes.length, 0);
});
