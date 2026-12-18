import assert from 'node:assert/strict';
import { once } from 'node:events';
import { test } from 'node:test';
import pg from 'pg';
import { createHttpServer } from '../../apps/api/src/http-server.ts';
import { tripHttp } from '../../apps/api/src/trips/http.ts';
import { postgresTrips } from '../../apps/api/src/trips/postgres.ts';
import { fixtureAuthenticate } from '../../apps/api/src/auth.ts';
import { setupSchema, schemaUrl } from '../helpers/db.mjs';

const T1 = '11111111-1111-1111-1111-111111111111';
const T2 = '22222222-2222-2222-2222-222222222222';

test('dated-trip discovery: role scoping, aggregation, and revocation', async t => {
  const connectionString = process.env.TRAQBUS_TEST_DATABASE_URL;
  assert(connectionString, 'Set TRAQBUS_TEST_DATABASE_URL');
  const { setup, schema, cleanup } = await setupSchema(connectionString);
  t.after(cleanup);
  const date = '2026-12-02';
  // One school: a dispatcher, crew c1 (on T1), crew c2 (on T2), a revoked crew,
  // guardian g1 linked to stu1+stu2 (both on T1), guardian g2 linked to stu3 (on T2).
  await setup.query(`
    INSERT INTO schools VALUES ('s1');
    INSERT INTO students (school_id, id, roster_number) VALUES ('s1','stu1','1'), ('s1','stu2','2'), ('s1','stu3','3'), ('s1','stuoff','9');
    INSERT INTO school_members (school_id, user_id, role) VALUES
      ('s1','disp','dispatcher'), ('s1','c1','crew'), ('s1','c2','crew'),
      ('s1','cr','crew'), ('s1','g1','guardian'), ('s1','g2','guardian'), ('s1','gnolink','guardian');
    UPDATE school_members SET revoked_at = now(), revoked_by = 'operator:test', revoke_reason = 'test' WHERE user_id = 'cr';
    -- g2 is also linked to stuoff, who is on no trip's roster, so it must not surface a trip.
    INSERT INTO guardian_links (school_id, student_id, guardian_id) VALUES ('s1','stu1','g1'), ('s1','stu2','g1'), ('s1','stu3','g2'), ('s1','stuoff','g2');
    INSERT INTO trips (school_id, id, service_date, crew_id) VALUES ('s1','${T1}','${date}','c1'), ('s1','${T2}','${date}','c2');
    INSERT INTO trip_students (school_id, trip_id, student_id) VALUES
      ('s1','${T1}','stu1'), ('s1','${T1}','stu2'), ('s1','${T2}','stu3');
  `);
  const pool = new pg.Pool({ connectionString: schemaUrl(connectionString, schema) });
  t.after(() => pool.end());
  const server = createHttpServer(tripHttp(postgresTrips(pool), fixtureAuthenticate(pool), () => {}));
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => new Promise(resolve => { server.close(resolve); server.closeAllConnections?.(); }));
  const origin = 'http://127.0.0.1:' + server.address().port;
  async function get(user, role, day = date) {
    const response = await fetch(origin + '/v1/trips?serviceDate=' + day, {
      headers: { 'x-test-user': user, 'x-test-school': 's1', 'x-test-role': role },
    });
    const body = await response.json();
    return { status: response.status, trips: body.trips };
  }
  const found = async (user, role, day) => { const r = await get(user, role, day); assert.equal(r.status, 200); return r.trips.map(({ tripId, status, studentIds, studentCount, routeName, crewName, vehicleRegistration }) => ({ tripId, status, studentIds, studentCount, routeName, crewName, vehicleRegistration })); };
  // Exception fields (delay, crew, bus) are covered in trip-exceptions.test.mjs.

  assert.deepEqual(await found('disp', 'dispatcher'), [
    { tripId: T1, status: 'scheduled', studentIds: [], studentCount: 2, routeName: null, crewName: null, vehicleRegistration: null },
    { tripId: T2, status: 'scheduled', studentIds: [], studentCount: 1, routeName: null, crewName: null, vehicleRegistration: null },
  ], 'dispatcher sees all school trips');
  assert.deepEqual(await found('c1', 'crew'), [{ tripId: T1, status: 'scheduled', studentIds: [], studentCount: 2, routeName: null, crewName: null, vehicleRegistration: null }], 'crew sees only its assigned trip');
  assert.deepEqual(await found('c2', 'crew'), [{ tripId: T2, status: 'scheduled', studentIds: [], studentCount: 1, routeName: null, crewName: null, vehicleRegistration: null }]);
  // Guardian linked to two students on one trip -> one row, studentIds aggregated and sorted.
  assert.deepEqual(await found('g1', 'guardian'), [{ tripId: T1, status: 'scheduled', studentIds: ['stu1', 'stu2'], studentCount: null, routeName: null, crewName: null, vehicleRegistration: null }], 'multi-student collapses to one trip row');
  // g1 is not linked to stu3 on T2 and does not see it; g2 is not linked to T1's students.
  // g2 is linked to stu3 (on T2) and stuoff (on no roster): only T2 surfaces, roster gates visibility.
  assert.deepEqual(await found('g2', 'guardian'), [{ tripId: T2, status: 'scheduled', studentIds: ['stu3'], studentCount: null, routeName: null, crewName: null, vehicleRegistration: null }], 'roster membership, not just the link, gates guardian visibility');
  assert.deepEqual(await found('g1', 'guardian', '2026-12-03'), [], 'empty on a date with no trips');

  // Crew picker: the office lists active crew by name; nobody else may.
  await setup.query(`UPDATE school_members SET display_name = 'Asha' WHERE user_id = 'c2'`);
  async function crewList(user, role) {
    const response = await fetch(origin + '/v1/crew', { headers: { 'x-test-user': user, 'x-test-school': 's1', 'x-test-role': role } });
    return { status: response.status, body: await response.json() };
  }
  assert.deepEqual(await crewList('disp', 'dispatcher'), { status: 200, body: { crew: [{ userId: 'c2', name: 'Asha' }, { userId: 'c1', name: null }] } }, 'revoked crew are left out, named first');
  assert.equal((await crewList('c1', 'crew')).status, 403);
  assert.equal((await crewList('g1', 'guardian')).status, 403);
  assert.equal((await found('disp', 'dispatcher'))[1].crewName, 'Asha', 'the board names the crew');
  assert.equal((await found('g2', 'guardian'))[0].crewName, null, 'a guardian does not get crew names');

  // Child selection: a guardian lists exactly their linked students (sorted by id).
  async function students(user, role) {
    const response = await fetch(origin + '/v1/students', { headers: { 'x-test-user': user, 'x-test-school': 's1', 'x-test-role': role } });
    const body = await response.json();
    return { status: response.status, students: body.students };
  }
  assert.deepEqual(await students('g1', 'guardian'),
    { status: 200, students: [{ studentId: 'stu1', rosterNumber: '1', name: null, class: null }, { studentId: 'stu2', rosterNumber: '2', name: null, class: null }] });
  assert.deepEqual((await students('g2', 'guardian')).students,
    [{ studentId: 'stu3', rosterNumber: '3', name: null, class: null }, { studentId: 'stuoff', rosterNumber: '9', name: null, class: null }], 'includes all linked students, even off-roster');
  assert.deepEqual(await students('gnolink', 'guardian'), { status: 200, students: [] }, 'a guardian with no links gets an empty list');
  const roster = await students('disp', 'dispatcher');
  assert.equal(roster.status, 200, 'dispatcher lists the school roster');
  assert.deepEqual(roster.students.map(s => s.studentId), ['stu1', 'stu2', 'stu3', 'stuoff'], 'whole school, roster order');
  assert.equal((await students('c1', 'crew')).status, 403, 'crew cannot list students');

  // A revoked member cannot authenticate (role resolves to no non-revoked row).
  assert.equal((await get('cr', 'crew')).status, 401, 'revoked member denied');
  // An account cannot act as a role it does not hold.
  assert.equal((await get('g1', 'dispatcher')).status, 401, 'role not held denied');
});
