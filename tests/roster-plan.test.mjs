import assert from 'node:assert/strict';
import { test } from 'node:test';
import { normalizePhone, parseCsv, planImport, readHeader } from '../apps/api/src/roster/plan.ts';
import { rosterText } from '../packages/i18n/src/roster.ts';

const existing = () => ({
  rosterKey: null,
  students: new Map([['101', 'stu_a'], ['102', 'stu_b']]),
  routes: new Map([
    ['morning', { id: 'r1', stops: new Map([['park gate', 'p1'], ['lake', 'p2']]) }],
    ['evening', { id: 'r2', stops: new Map([['park gate', 'q1']]) }],
    ['dup', 'ambiguous'],
  ]),
  stops: new Map([['stu_a|r1', 'p1']]),
  phones: new Map([['stu_a', new Set(['+919876543210'])]]),
  details: new Map([['stu_a', { name: 'Asha Verma', class: '6-A' }], ['stu_b', { name: null, class: null }]]),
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
    { key: { roll: 0, cls: null, section: null }, pairs: [{ route: 1, stop: 2 }, { route: 3, stop: 4 }], phones: [5, 6],
      name: null, cls: { cls: null, section: null } });
  assert.deepEqual(readHeader(['Adm No', 'Student Name', 'Class-Section']), { key: { admission: 0 }, pairs: [], phones: [], name: 1, cls: { both: 2 } });
  assert.deepEqual(readHeader(['Roll', 'NAAM', 'Grade', 'Sec']).cls, { cls: 2, section: 3 });
  assert.deepEqual(readHeader(['Class', 'Sec', 'Roll No', 'Adm. No.']).key, { admission: 3 }, 'admission number wins');
  assert.deepEqual(readHeader(['Std', 'Division', 'Roll']).key, { roll: 2, cls: 0, section: 1 });
  assert.deepEqual(readHeader(['name', 'class']), { code: 'noKeyColumn' });
  assert.deepEqual(readHeader(['roll', 'route']), { code: 'stopColumnMissing', vars: { column: 'route' } });
  assert.deepEqual(readHeader(['roll', 'stop']), { code: 'routeColumnMissing', vars: { column: 'stop' } });
  assert.deepEqual(readHeader(['roll', 'phone', 'phone 2', 'mobile 3']), { code: 'tooManyPhoneColumns', vars: { max: 2 } });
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
    '107,,,,,12345',                                  // bad phone: skipped with a warning
    '108,,,,,', '108,,,,,',                           // duplicate roll
  ].join('\n');
  const plan = planImport(csv, existing());
  assert.equal(plan.fileError, undefined);
  assert.deepEqual(plan.summary, { create: 2, update: 1, unchanged: 1, error: 5 });
  const by = Object.fromEntries(plan.rows.map(r => [r.line, r]));
  assert.equal(by[2].action, 'unchanged');
  assert.deepEqual(by[3].changes, ['Morning: Lake', 'Evening: park gate', '1 guardian phone added']);
  assert.deepEqual(by[4].changes, ['New student']);
  assert.match(by[5].errors[0], /No route named "Nowhere"/);
  assert.match(by[6].errors[0], /both the route and the stop/);
  assert.match(by[7].errors[0], /Two routes are named/);
  assert.equal(by[8].action, 'create');
  assert.match(by[8].warnings[0], /Skipped "12345": not a 10-digit/);
  assert.match(by[9].errors[0], /more than once/);
  assert.deepEqual(plan.apply.find(r => r.roll === '102'), { roll: '102', studentId: 'stu_b', name: null, cls: null, stops: [{ routeId: 'r1', stopId: 'p2' }, { routeId: 'r2', stopId: 'q1' }], phones: ['+919123456789'] });
  assert.equal(plan.notInFile, 0);
  // Every English message has its code beside it, in the same order (#169).
  for (const r of plan.rows) for (const kind of ['errors', 'warnings', 'changes']) {
    assert.deepEqual(r.notes[kind].map(n => rosterText(n, 'en')), r[kind], `line ${r.line} ${kind}`);
  }
  assert.deepEqual(by[5].notes.errors, [{ code: 'noRoute', vars: { route: 'Nowhere' } }]);
  assert.equal(rosterText(by[5].notes.errors[0], 'hi'), '"Nowhere" नाम का कोई रूट नहीं है। पहले इसे रूट में जोड़ें।');
});

test('plan: a file problem comes with its code, and key types are named in the reader\'s language', () => {
  const plan = planImport('admission number\nA1', { ...existing(), rosterKey: 'roll' });
  assert.deepEqual(plan.fileErrorNote, { code: 'keyMismatch', vars: { was: 'roll', now: 'admission' } });
  assert.match(plan.fileError, /matched by roll number, but this file uses admission number\./);
  assert.match(rosterText(plan.fileErrorNote, 'hi'), /रोल नंबर से होता है, पर यह फ़ाइल एडमिशन नंबर/);
  assert.deepEqual(planImport('roll\n"101', existing()).fileErrorNote, { code: 'quoteNotClosed' });
  assert.equal(rosterText({ code: 'fromTheFuture' }, 'hi'), 'fromTheFuture', 'an unknown code shows itself, not nothing');
  assert.equal(rosterText({ code: 'constructor' }, 'en'), 'constructor', 'object built-ins are not codes');
});

test('plan: blank or missing phones never delete; listing numbers replaces them', () => {
  assert.deepEqual(planImport('roll\n101', existing()).rows[0].changes, []);
  assert.deepEqual(planImport('roll,phone\n101,', existing()).rows[0].changes, [], 'a blank cell keeps the contacts');
  assert.deepEqual(planImport('roll,phone\n101,landline 2345', existing()).rows[0].changes, [], 'only an unusable number: kept too');
  const replaced = planImport('roll,phone\n101,9123456789', existing());
  assert.deepEqual(replaced.rows[0].changes, ['1 guardian phone added', '1 guardian phone removed']);
  assert.equal(replaced.phonesRemoved, 1);
  assert.equal(planImport('roll\n101', existing()).notInFile, 1, 'students missing from the file are counted, never deleted');
});

test('plan: a file with a different key type than earlier imports is refused', () => {
  const ex = { ...existing(), rosterKey: 'class_roll' };
  assert.match(planImport('admission no\nA1\n', ex).fileError, /matched by class, section and roll number, but this file uses admission number/);
  assert.equal(planImport('class,roll\n6,1\n', ex).fileError, undefined);
  assert.equal(planImport('class,roll\n6,1\n', existing()).keyType, 'class_roll');
});

test('plan: guards against key slips', () => {
  const big = { ...existing(), students: new Map(Array.from({ length: 30 }, (_, i) => [String(i).padStart(5, '0'), 'stu_' + i])) };
  const dropped = 'roll\n' + Array.from({ length: 30 }, (_, i) => String(i)).join('\n');
  assert.match(planImport(dropped, big).fileError, /drop leading zeros/);
  assert.equal(planImport('roll\n' + Array.from({ length: 30 }, (_, i) => String(i).padStart(5, '0')).join('\n'), big).fileError, undefined);
  assert.match(planImport('class,section,roll\n6,,A-12\n', existing()).rows[0].errors[0], /cannot contain "-"/);
});

test('plan: header cap, duplicate columns, formula-like keys', () => {
  assert.match(planImport(['roll', ...Array.from({ length: 40 }, (_, i) => 'x' + i)].join(',') + '\n1', existing()).fileError, /At most 32 columns/);
  const started = Date.now();
  planImport(Array.from({ length: 40000 }, () => 'route,stop').join(',') + '\n1', existing());
  assert.ok(Date.now() - started < 200, 'a huge header is refused quickly');
  assert.match(planImport('roll,Phone,phone\n1,,', existing()).fileError, /appears twice/);
  assert.match(planImport('roll\n=cmd()', existing()).rows[0].errors[0], /cannot start with/);
});

test('plan: name and class are set from the file, a blank cell keeps them (ADR 0017)', () => {
  const plan = planImport('roll,student name,class-section\n101,Asha Verma,6-A\n102,Ravi Kumar,7-B\n103,,\n104,=HYPERLINK(),\n', existing());
  const by = Object.fromEntries(plan.rows.map(r => [r.roll, r]));
  assert.equal(by['101'].action, 'unchanged', 'the same name and class change nothing');
  assert.deepEqual([by['102'].action, by['102'].name, by['102'].class, by['102'].changes], ['update', 'Ravi Kumar', '7-B', ['Name: Ravi Kumar', 'Class: 7-B']]);
  assert.deepEqual([by['103'].name, by['103'].class], [null, null]);
  assert.match(by['104'].errors[0], /name and class cannot start with/);
  assert.deepEqual(plan.apply.find(r => r.roll === '102'), { roll: '102', studentId: 'stu_b', name: 'Ravi Kumar', cls: '7-B', stops: [], phones: null });
  assert.deepEqual(planImport('roll,name\n101,\n', existing()).rows[0].changes, [], 'a blank name keeps the stored one');
  const long = planImport(`roll,name,class\n101,${'x'.repeat(101)},${'y'.repeat(21)}\n`, existing()).rows[0];
  assert.deepEqual(long.notes.errors.map(n => n.code), ['nameTooLong', 'classTooLong']);
  assert.equal(rosterText({ code: 'name', vars: { name: 'Asha' } }, 'hi'), 'नाम: Asha');
  const hidden = planImport('roll,name\n101,Asha\u202eamreV\n', existing()).rows[0];
  assert.deepEqual(hidden.notes.errors.map(n => n.code), ['hiddenChars'], 'a direction override cannot disguise a name');
});

test('plan: file-level errors', () => {
  assert.match(planImport('roll\n', existing()).fileError, /no student rows/);
  assert.match(planImport('name\nx', existing()).fileError, /roll number/);
  assert.match(planImport('roll\n' + Array.from({ length: 5001 }, (_, i) => i).join('\n'), existing()).fileError, /At most 5000/);
});

test('plan: roll numbers that restart per class become distinct students', () => {
  const ex = { ...existing(), students: new Map([['6-A-1', 'stu_x']]) };
  const plan = planImport('class,section,roll,route,stop\n6,A,1,MORNING,park-gate\n6,B,1,,\n7,,1,,\n6,A,2,,\n,A,3,,\n', ex);
  assert.deepEqual(plan.rows.map(r => [r.roll, r.action]), [['6-A-1', 'update'], ['6-B-1', 'create'], ['7-1', 'create'], ['6-A-2', 'create'], ['', 'error']]);
  assert.match(plan.rows[4].errors[0], /Class is empty/);
  assert.deepEqual(plan.rows[0].changes, ['Class: 6-A', 'MORNING: park-gate'], 'route and stop names match ignoring case and punctuation');
  assert.match(planImport('admission no\nA1\nA1\n', ex).rows[0].errors[0], /admission number appears more than once/);
});
