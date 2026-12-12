import assert from 'node:assert/strict';
import { test } from 'node:test';
import { rosterImport, rosterImportHttp } from '../../apps/api/src/roster/import.ts';
import { runtimeSchema } from '../helpers/runtime-schema.mjs';

test('roster import: preview writes nothing, apply is all-or-nothing, re-import is a no-op', async t => {
  const { setup, pool } = await runtimeSchema(t);
  await setup.query(`INSERT INTO schools VALUES ('s1'), ('s2');
    INSERT INTO school_members (school_id, user_id, role) VALUES ('s1','disp','dispatcher'), ('s1','crew','crew'), ('s2','disp2','dispatcher');
    INSERT INTO students (school_id, id, roster_number) VALUES ('s1','stu_old','101'), ('s2','other','101');
    INSERT INTO routes (school_id, id, name) VALUES ('s1','r1','Morning'), ('s2','x1','Morning');
    INSERT INTO route_stops (school_id, route_id, id, position, name, latitude, longitude) VALUES
      ('s1','r1','p1',0,'Park Gate',12.9,77.5), ('s1','r1','p2',1,'Lake',12.91,77.5), ('s2','x1','z1',0,'Park Gate',1,1)`);
  const store = rosterImport(pool);
  // As the admin app does: preview, then apply with the preview's fingerprint.
  const importCsv = async (actor, csv) => store.run(actor, csv, true, (await store.run(actor, csv, false)).planHash);
  const disp = { userId: 'disp', schoolId: 's1', role: 'dispatcher' };
  const count = async (sql) => Number((await setup.query(sql)).rows[0].n);

  const csv = 'Roll No,Route,Stop,Parent Mobile,Phone 2\n101,Morning,Park Gate,98765 43210,\n102,morning,lake,+91 91234 56789,9876543210\n103,,,,\n';
  const preview = await store.run(disp, csv, false);
  assert.deepEqual(preview.summary, { create: 2, update: 1, unchanged: 0, error: 0 });
  assert.equal(preview.applied, false);
  assert.equal(await count("SELECT count(*) n FROM students WHERE school_id = 's1'"), 1, 'preview writes nothing');

  await assert.rejects(store.run(disp, csv, true), /Preview the file/);
  const applied = await store.run(disp, csv, true, preview.planHash);
  assert.equal(applied.applied, true);
  const students = (await setup.query("SELECT id, roster_number FROM students WHERE school_id = 's1' ORDER BY roster_number")).rows;
  assert.deepEqual(students.map(s => s.roster_number), ['101', '102', '103']);
  assert.ok(students.slice(1).every(s => /^stu_[A-Za-z0-9_-]{16}$/.test(s.id)), 'new students get opaque random ids');
  const id102 = students[1].id;
  assert.deepEqual((await setup.query("SELECT student_id, stop_id FROM student_stops WHERE school_id = 's1' ORDER BY stop_id")).rows,
    [{ student_id: 'stu_old', stop_id: 'p1' }, { student_id: id102, stop_id: 'p2' }]);
  assert.deepEqual((await setup.query("SELECT phone FROM guardian_contacts WHERE student_id = $1 ORDER BY phone", [id102])).rows.map(r => r.phone),
    ['+919123456789', '+919876543210']);
  assert.equal(await count("SELECT count(*) n FROM students WHERE school_id = 's2'"), 1, 'other school untouched');

  const again = await importCsv(disp, csv);
  assert.deepEqual(again.summary, { create: 0, update: 0, unchanged: 3, error: 0 }, 're-import is a no-op');
  assert.equal(await count("SELECT count(*) n FROM students WHERE school_id = 's1'"), 3);

  // One bad row: nothing is written, and the report says which line.
  const bad = await importCsv(disp, 'roll,route,stop\n104,,\n105,Morning,Nowhere\n');
  assert.equal(bad.applied, false);
  assert.deepEqual(bad.rows.filter(r => r.action === 'error').map(r => r.line), [3]);
  assert.equal(await count("SELECT count(*) n FROM students WHERE school_id = 's1' AND roster_number = '104'"), 0, 'all or nothing');

  // A blank phone cell or no phone column keeps contacts; a listed number replaces them.
  await importCsv(disp, 'roll\n102\n');
  await importCsv(disp, 'roll,phone\n102,\n');
  assert.equal(await count(`SELECT count(*) n FROM guardian_contacts WHERE student_id = '${id102}'`), 2);
  await importCsv(disp, 'roll,phone\n102,9000000001\n');
  assert.equal(await count(`SELECT count(*) n FROM guardian_contacts WHERE student_id = '${id102}'`), 1);

  // The roster changed between preview and apply: refused, nothing unreviewed is written.
  const drift = 'roll\n200\n201\n';
  const seen = await store.run(disp, drift, false);
  await setup.query("INSERT INTO students (school_id, id, roster_number) VALUES ('s1', 'stu_new', '200')");
  await assert.rejects(store.run(disp, drift, true, seen.planHash), /changed since your preview/);
  assert.equal(await count("SELECT count(*) n FROM students WHERE school_id = 's1' AND roster_number = '201'"), 0);

  await assert.rejects(store.run({ userId: 'crew', schoolId: 's1', role: 'crew' }, csv, false), /not allowed/);
  // The first import fixed the key type (roll); a file keyed by admission number is refused.
  assert.equal((await setup.query("SELECT roster_key FROM schools WHERE id = 's1'")).rows[0].roster_key, 'roll');
  assert.match((await store.run(disp, 'admission number\nA1\n', false)).fileError, /matched by roll number/);
  await assert.rejects(pool.query("UPDATE schools SET id = 'zz' WHERE id = 's1'"), /permission denied/, 'only roster_key is writable');

  const http = rosterImportHttp(store, async () => disp, () => {});
  const post = body => http(new Request('http://x/v1/roster/import', { method: 'POST', body: JSON.stringify(body), headers: { 'content-type': 'application/json' } }));
  assert.equal((await post({ csv: 1 })).status, 400);
  const res = await post({ csv: 'roll\n106\n' });
  assert.equal(res.status, 200);
  assert.equal((await res.json()).summary.create, 1);
});

test('roster import: 5000 rows apply within a few seconds', async t => {
  const { setup, pool } = await runtimeSchema(t);
  await setup.query(`INSERT INTO schools VALUES ('s1'); INSERT INTO school_members (school_id, user_id, role) VALUES ('s1','disp','dispatcher')`);
  const csv = 'roll,phone\n' + Array.from({ length: 5000 }, (_, i) => `R${i},9${String(100000000 + i)}`).join('\n');
  const started = Date.now();
  const store = rosterImport(pool), actor = { userId: 'disp', schoolId: 's1', role: 'dispatcher' };
  const result = await store.run(actor, csv, true, (await store.run(actor, csv, false)).planHash);
  const ms = Date.now() - started;
  assert.equal(result.summary.create, 5000);
  assert.ok(ms < 5_000, `took ${ms} ms`);
  t.diagnostic(`5000-row import: ${ms} ms`);
});
