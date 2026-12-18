// Student name and class (ADR 0017): set by the roster import, shown to the office, the trip's
// crew and the child's own guardians, never to another family.
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { test } from 'node:test';
import { rosterImport } from '../../apps/api/src/roster/import.ts';
import { attendanceStore } from '../../apps/api/src/trips/attendance.ts';
import { postgresTrips } from '../../apps/api/src/trips/postgres.ts';
import { runtimeSchema } from '../helpers/runtime-schema.mjs';

test('student names: import sets name and class, a blank cell keeps them, only the own family sees them', async t => {
  const { setup, pool } = await runtimeSchema(t);
  await setup.query(`INSERT INTO schools VALUES ('s1');
    INSERT INTO school_members (school_id, user_id, role) VALUES
      ('s1','disp','dispatcher'), ('s1','crew','crew'), ('s1','crew2','crew'), ('s1','gA','guardian'), ('s1','gB','guardian');
    INSERT INTO students (school_id, id, roster_number) VALUES ('s1','kidA','101'), ('s1','kidB','102')`);
  const store = rosterImport(pool);
  const disp = { userId: 'disp', schoolId: 's1', role: 'dispatcher' };
  const importCsv = async csv => store.run(disp, csv, true, (await store.run(disp, csv, false)).planHash);
  const stored = async () => (await setup.query("SELECT roster_number, name, class FROM students WHERE school_id = 's1' ORDER BY roster_number")).rows;

  const preview = await store.run(disp, 'Adm No,Student Name,Class,Section\n101,Asha Verma,6,A\n102,Ravi Kumar,7,\n103,Meera Iyer,8,C\n', false);
  assert.deepEqual(preview.rows.map(r => [r.roll, r.name, r.class]), [['101', 'Asha Verma', '6-A'], ['102', 'Ravi Kumar', '7'], ['103', 'Meera Iyer', '8-C']]);
  assert.equal((await stored())[0].name, null, 'preview writes nothing');
  assert.equal((await importCsv('Adm No,Student Name,Class,Section\n101,Asha Verma,6,A\n102,Ravi Kumar,7,\n103,Meera Iyer,8,C\n')).applied, true);
  assert.deepEqual(await stored(), [
    { roster_number: '101', name: 'Asha Verma', class: '6-A' }, { roster_number: '102', name: 'Ravi Kumar', class: '7' },
    { roster_number: '103', name: 'Meera Iyer', class: '8-C' }]);
  const again = await importCsv('adm no,naam,class-section\n101,,\n102,Ravi K,\n');
  assert.deepEqual(again.summary, { create: 0, update: 1, unchanged: 1, error: 0 });
  assert.deepEqual((await stored()).slice(0, 2), [
    { roster_number: '101', name: 'Asha Verma', class: '6-A' }, { roster_number: '102', name: 'Ravi K', class: '7' }], 'blank cells keep the stored values');
  await assert.rejects(setup.query("UPDATE students SET name = '' WHERE id = 'kidA'"), /check constraint/);

  await setup.query("INSERT INTO guardian_links (school_id, student_id, guardian_id) VALUES ('s1','kidA','gA'), ('s1','kidB','gB')");
  const trips = postgresTrips(pool);
  const tripId = randomUUID();
  await trips.publish(disp, tripId, 'crew', ['kidA', 'kidB'], new Date().toISOString().slice(0, 10));
  const gA = { userId: 'gA', schoolId: 's1', role: 'guardian' };
  assert.deepEqual(await trips.listStudentsForGuardian(gA), [{ studentId: 'kidA', rosterNumber: '101', name: 'Asha Verma', class: '6-A' }]);
  assert.deepEqual((await trips.listStudentsForGuardian({ ...gA, userId: 'gB' })).map(s => s.name), ['Ravi K']);
  const seen = JSON.stringify(await trips.listForDate(gA, new Date().toISOString().slice(0, 10)));
  assert.ok(!seen.includes('Ravi'), 'the trip list never carries another family\'s child name');
  await assert.rejects(trips.guardianSnapshot(gA, tripId, 'kidB'));
  assert.equal((await trips.listStudentsForSchool(disp)).find(s => s.studentId === 'kidB').name, 'Ravi K');

  const attendance = attendanceStore(pool);
  const rows = await attendance.list({ userId: 'crew', schoolId: 's1', role: 'crew' }, tripId);
  assert.deepEqual(rows.map(r => [r.rosterNumber, r.name, r.class]), [['101', 'Asha Verma', '6-A'], ['102', 'Ravi K', '7']]);
  assert.equal((await attendance.list(disp, tripId)).length, 2, 'the office reads the same list');
  await assert.rejects(attendance.list({ userId: 'crew2', schoolId: 's1', role: 'crew' }, tripId), /not found/);
  await assert.rejects(attendance.list(gA, tripId), /not allowed/);
});
