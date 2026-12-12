import assert from 'node:assert/strict';
import { test } from 'node:test';
import { normalizePhone, parseCsv, planImport, readHeader } from '../apps/api/src/roster/plan.ts';

const existing = () => ({
  students: new Map([['101', 'stu_a'], ['102', 'stu_b']]),
  routes: new Map([
    ['morning', { id: 'r1', stops: new Map([['park gate', 'p1'], ['lake', 'p2']]) }],
    ['evening', { id: 'r2', stops: new Map([['park gate', 'q1']]) }],
    ['dup', 'ambiguous'],
  ]),
  stops: new Map([['stu_a|r1', 'p1']]),
  phones: new Map([['stu_a', new Set(['+919876543210'])]]),
});

test('csv: quotes, escaped quotes, CRLF, BOM, blank lines', () => {
  assert.deepEqual(parseCsv('﻿a,b\r\n"x, y","say ""hi"""\r\n\r\n1,\n'), [['a', 'b'], ['x, y', 'say "hi"'], ['1', '']]);
  assert.throws(() => parseCsv('a\n"open'), /not closed/);
});

test('phones: Indian mobiles in common formats; others refused', () => {
  for (const raw of ['9876543210', '+91 98765 43210', '09876543210', '(98765) 43210', '919876543210']) assert.equal(normalizePhone(raw), '+919876543210', raw);
  for (const raw of ['12345', '5876543210', '+1 415 555 0100', 'abc']) assert.equal(normalizePhone(raw), null, raw);
});

test('header: aliases, paired route and stop columns, limits', () => {
  assert.deepEqual(readHeader(['Roll No.', 'Route', 'Stop', 'Route 2', 'Stop 2', 'Parent Mobile', 'Guardian_Phone_2']),
    { roll: 0, pairs: [{ route: 1, stop: 2 }, { route: 3, stop: 4 }], phones: [5, 6] });
  assert.match(readHeader(['name', 'class']), /roll number/);
  assert.match(readHeader(['roll', 'route']), /matching stop/);
  assert.match(readHeader(['roll', 'stop']), /matching route/);
  assert.match(readHeader(['roll', 'phone', 'phone 2', 'mobile 3']), /At most 2/);
});

test('plan: create, update, unchanged, row errors; re-import of the same file changes nothing', () => {
  const csv = [
    'roll,route,stop,route 2,stop 2,phone',
    '101,Morning,Park Gate,,,98765 43210',          // unchanged
    '102,Morning,Lake,Evening,park gate,9123456789', // update: two stops, one phone
    '103,,,,,',                                       // new student, nothing else
    '104,Nowhere,X,,,',                               // unknown route
    '105,Morning,,,,',                                // half a pair
    '106,dup,a,,,',                                   // ambiguous route
    '107,,,,,12345',                                  // bad phone
    '108,,,,,', '108,,,,,',                           // duplicate roll
  ].join('\n');
  const plan = planImport(csv, existing());
  assert.equal(plan.fileError, undefined);
  assert.deepEqual(plan.summary, { create: 1, update: 1, unchanged: 1, error: 6 });
  const by = Object.fromEntries(plan.rows.map(r => [r.line, r]));
  assert.equal(by[2].action, 'unchanged');
  assert.deepEqual(by[3].changes, ['Morning: Lake', 'Evening: park gate', '1 guardian phone added']);
  assert.deepEqual(by[4].changes, ['New student']);
  assert.match(by[5].errors[0], /No route named "Nowhere"/);
  assert.match(by[6].errors[0], /both the route and the stop/);
  assert.match(by[7].errors[0], /Two routes are named/);
  assert.match(by[8].errors[0], /not a 10-digit/);
  assert.match(by[9].errors[0], /more than once/);
  assert.deepEqual(plan.apply.find(r => r.roll === '102'), { roll: '102', studentId: 'stu_b', stops: [{ routeId: 'r1', stopId: 'p2' }, { routeId: 'r2', stopId: 'q1' }], phones: ['+919123456789'] });
  assert.equal(plan.notInFile, 0);
});

test('plan: no phone columns leaves contacts alone; blank phones with a phone column remove them', () => {
  assert.deepEqual(planImport('roll\n101', existing()).rows[0].changes, []);
  assert.deepEqual(planImport('roll,phone\n101,', existing()).rows[0].changes, ['1 guardian phone removed']);
  assert.equal(planImport('roll\n101', existing()).notInFile, 1, 'students missing from the file are counted, never deleted');
});

test('plan: file-level errors', () => {
  assert.match(planImport('roll\n', existing()).fileError, /no student rows/);
  assert.match(planImport('name\nx', existing()).fileError, /roll number/);
  assert.match(planImport('roll\n' + Array.from({ length: 5001 }, (_, i) => i).join('\n'), existing()).fileError, /At most 5000/);
});
