import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { test } from 'node:test';
import { fixtureAuthenticate } from '../../apps/api/src/auth.ts';
import { verifyChain, verifyRows } from '../../apps/api/src/compliance/audit.ts';
import { complianceHttp } from '../../apps/api/src/compliance/http.ts';
import { profileStore } from '../../apps/api/src/compliance/profiles.ts';
import { reportStore } from '../../apps/api/src/compliance/report.ts';
import { manualVahan } from '../../apps/api/src/compliance/vahan.ts';
import { deviceStore } from '../../apps/api/src/devices/ingest.ts';
import { incidentStore } from '../../apps/api/src/incidents/incidents.ts';
import { runtimeSchema } from '../helpers/runtime-schema.mjs';
import { verifyAll, verifyExport } from '../../scripts/verify-audit.mjs';

const IMEI = '861234567890124';
const TRIP = '11111111-1111-4111-8111-111111111111';
const actor = { userId: 'disp', schoolId: 's1', role: 'dispatcher' };

test('trip audit log: every lifecycle event is chained per school, append only, and tampering is found', async t => {
  const { setup, pool } = await runtimeSchema(t);
  await setup.query(`INSERT INTO schools VALUES ('s1'), ('s2');
    INSERT INTO school_members (school_id, user_id, role) VALUES ('s1','disp','dispatcher'), ('s1','crew','crew'), ('s2','crew2','crew'), ('s2','disp2','dispatcher');
    INSERT INTO students (school_id, id, roster_number) VALUES ('s1','kid','7');
    INSERT INTO vehicles (school_id, id, registration) VALUES ('s1','bus1','DL01AB1234');
    INSERT INTO tracking_devices (id, school_id, vehicle_id, kind, secret_sha256, activated_at)
      VALUES ('${IMEI}','s1','bus1','ais140','${'a'.repeat(64)}', now())`);

  // Everything below runs as the API runtime role, under the production grants.
  await pool.query(`INSERT INTO trips (school_id, id, crew_id, service_date, location_source, vehicle_id) VALUES ('s1', $1, 'crew', current_date, 'device', 'bus1')`, [TRIP]);
  await pool.query(`INSERT INTO trip_students (school_id, trip_id, student_id) VALUES ('s1', $1, 'kid')`, [TRIP]);
  await pool.query(`UPDATE trips SET status = 'active', capture_session = gen_random_uuid() WHERE school_id = 's1' AND id = $1`, [TRIP]);
  await pool.query(`INSERT INTO attendance_events (school_id, trip_id, student_id, kind, recorded_at, recorded_by, client_event_id)
    VALUES ('s1', $1, 'kid', 'boarded', $2, 'crew', gen_random_uuid())`, [TRIP, Date.now()]);
  const devices = deviceStore(pool);
  const press = at => devices.recordEvent(IMEI, { schoolId: 's1', vehicleId: 'bus1' }, { kind: 'emergency', capturedAt: at, live: true, latitude: 28.6, longitude: 77.2, fields: ['EPB'] });
  await press(Date.now() - 2000);
  await press(Date.now() - 1000); // joins the open incident: not a new audit event
  const incidents = incidentStore(pool);
  const [incident] = (await incidents.list(actor)).incidents;
  await incidents.acknowledge(actor, incident.id);
  await incidents.resolve(actor, incident.id, 'test', null);
  await pool.query(`UPDATE trips SET status = 'completed', final_sequence = 0 WHERE school_id = 's1' AND id = $1`, [TRIP]);
  await pool.query(`INSERT INTO trips (school_id, id, crew_id, service_date) VALUES ('s2', gen_random_uuid(), 'crew2', current_date)`);

  const { rows: [added] } = await setup.query(`SELECT seq::int, kind, trip_id, event FROM trip_audit_log WHERE school_id = 's1' AND seq = 1`);
  assert.deepEqual([added.kind, added.trip_id, added.event], ['device.add', null, { deviceId: IMEI, vehicleId: 'bus1', deviceKind: 'ais140', activated: true }], 'tracker changes are chained too');
  const { rows } = await setup.query(`SELECT seq::int - 1 AS seq, kind, trip_id, event FROM trip_audit_log WHERE school_id = 's1' AND seq > 1 ORDER BY seq`);
  assert.deepEqual(rows.map(r => [r.seq, r.kind]), [[1, 'trip.publish'], [2, 'trip.start'], [3, 'attendance'], [4, 'panic.open'],
    [5, 'panic.acknowledge'], [6, 'panic.resolve'], [7, 'trip.end']]);
  assert.deepEqual([rows[0].event.publishedBy, rows[0].event.plannedStart, rows[0].event.repeatedFrom], [null, null, null], 'publish names its publisher, time and source when set');
  assert.ok(rows.every(r => r.trip_id === TRIP), 'the panic is tied to the trip running on the bus');
  assert.deepEqual([rows[2].event.studentId, rows[2].event.mark, rows[2].event.recordedBy], ['kid', 'boarded', 'crew']);
  assert.deepEqual([rows[5].event.by, rows[5].event.resolution], ['disp', 'test']);
  assert.deepEqual([rows[6].event.from, rows[6].event.to, rows[6].event.finalSequence], ['active', 'completed', 0]);
  assert.deepEqual((await setup.query(`SELECT seq::int, kind FROM trip_audit_log WHERE school_id = 's2'`)).rows, [{ seq: 1, kind: 'trip.publish' }], 'each school has its own chain');

  // The verify endpoint (dispatcher of the school only).
  const handler = complianceHttp({ profiles: profileStore(pool), report: reportStore(pool), vahan: manualVahan, pool }, fixtureAuthenticate(pool), e => { throw e; });
  const verify = async (user, school, role) => {
    const res = await handler(new Request('http://x/v1/compliance/audit', { headers: { 'x-test-user': user, 'x-test-school': school, 'x-test-role': role } }));
    return { status: res.status, body: await res.json() };
  };
  let result = await verify('disp', 's1', 'dispatcher');
  assert.deepEqual([result.status, result.body.ok, result.body.checked, result.body.head.seq, result.body.firstBroken], [200, true, 8, 8, null]);
  assert.equal((await verify('crew', 's1', 'crew')).status, 403);
  assert.equal((await verify('disp2', 's2', 'dispatcher')).body.checked, 1);

  const download = (user, role) => handler(new Request('http://x/v1/compliance/audit/export', {
    headers: { 'x-test-user': user, 'x-test-school': 's1', 'x-test-role': role },
  }));
  assert.equal((await download('crew', 'crew')).status, 403);
  const exported = await download('disp', 'dispatcher');
  assert.equal(exported.status, 200);
  const lines = (await exported.text()).trimEnd().split('\n');
  assert.equal((await verifyExport(lines)).checked, 8);
  await assert.rejects(verifyExport(lines.slice(0, -1)), /Incomplete/);

  // Only source-table triggers may append under the runtime role.
  await assert.rejects(pool.query(`UPDATE trip_audit_log SET kind = 'trip.end'`), /permission denied/);
  await assert.rejects(pool.query('DELETE FROM trip_audit_log'), /permission denied/);
  await assert.rejects(pool.query('TRUNCATE trip_audit_log'), /permission denied/);
  await assert.rejects(pool.query(`INSERT INTO trip_audit_log (school_id, seq, kind, event) VALUES ('s1', 99, 'trip.end', '{}')`), /permission denied/);
  await assert.rejects(pool.query(`INSERT INTO trip_audit_log (school_id, kind, event) VALUES ('s1', 'trip.status', '{}')`), /permission denied/);
  // Not even the owner can edit through the table.
  await assert.rejects(setup.query(`UPDATE trip_audit_log SET kind = 'trip.end' WHERE school_id = 's1' AND seq = 1`), /append only/);
  await assert.rejects(setup.query(`DELETE FROM trip_audit_log WHERE school_id = 's1'`), /append only/);
  await assert.rejects(setup.query('TRUNCATE trip_audit_log'), /append only/);
  assert.equal((await verifyChain(pool, 's1')).checked, 8);

  // Concurrent writers still make one unbroken chain.
  await Promise.all(Array.from({ length: 20 }, () => pool.query(
    `INSERT INTO trips (school_id, id, crew_id, service_date) VALUES ('s1', $1, 'crew', current_date)`, [randomUUID()])));
  result = await verifyChain(pool, 's1', 7);
  assert.deepEqual([result.ok, result.checked, result.head.seq], [true, 28, 28], 'checked across pages of 7');

  // Tampering, simulated by an owner who switches the guard trigger off: the first broken link is found.
  const all = (await setup.query(`SELECT school_id, seq, kind, trip_id::text, recorded_at, event, canonical, prev_hash, hash
    FROM trip_audit_log WHERE school_id = 's1' ORDER BY seq`)).rows;
  assert.equal(verifyRows(all).ok, true);
  assert.deepEqual(verifyRows(all.filter(r => Number(r.seq) !== 5)).firstBroken, { seq: 6, reason: 'expected sequence 5, found 6 (a row is missing or out of order)' });
  await setup.query(`ALTER TABLE trip_audit_log DISABLE TRIGGER trip_audit_keep;
    UPDATE trip_audit_log SET event = jsonb_set(event, '{mark}', '"absent"') WHERE school_id = 's1' AND seq = 3`);
  assert.deepEqual((await verifyChain(pool, 's1')).firstBroken, { seq: 3, reason: 'row differs from what was hashed' });
  // A careful forger rewrites the hashed text and hash too: the next link no longer matches.
  await setup.query(`UPDATE trip_audit_log SET canonical = jsonb_set(canonical::jsonb, '{event,mark}', '"absent"')::text WHERE school_id = 's1' AND seq = 3;
    UPDATE trip_audit_log SET hash = encode(sha256(convert_to(prev_hash || canonical, 'UTF8')), 'hex') WHERE school_id = 's1' AND seq = 3;
    ALTER TABLE trip_audit_log ENABLE TRIGGER trip_audit_keep`);
  result = await verifyChain(pool, 's1');
  assert.deepEqual([result.ok, result.checked, result.head.seq, result.firstBroken], [false, 3, 3, { seq: 4, reason: 'link does not match the previous row' }]);

  // The script reports every school in the schema it is pointed at.
  const url = new URL(process.env.TRAQBUS_TEST_DATABASE_URL);
  url.searchParams.set('options', `-c search_path=${(await setup.query('SELECT current_schema() AS s')).rows[0].s}`);
  assert.deepEqual((await verifyAll(url.toString())).map(r => [r.schoolId, r.ok, r.firstBroken?.seq ?? null]), [['s1', false, 4], ['s2', true, null]]);
});
