// Roster CSV import (#116, ADR 0013): parsing and planning, with no database. The plan says what
// each row will do, so the dispatcher sees a report before anything changes, and the same file
// imported twice changes nothing the second time.
import { rosterText, type RosterCode, type RosterNote } from '../../../../packages/i18n/src/roster.ts';

// Every message in the report is a code with values (#169): the school office app shows it in the
// reader's language, and the English string next to it is rendered from the same catalog.
const note = (code: RosterCode, vars?: RosterNote['vars']): RosterNote => (vars ? { code, vars } : { code });

export const MAX_ROWS = 5000;
export const MAX_PHONES = 2;
// A real roster has a handful of columns. The cap also keeps header matching cheap.
export const MAX_COLUMNS = 32;

// RFC 4180: commas, double quotes ("" is a quote), CR/LF line ends, a UTF-8 BOM (Excel adds one).
export class UnclosedQuote extends Error {}

export function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [], field = '', quoted = false, i = text.charCodeAt(0) === 0xfeff ? 1 : 0;
  for (; i < text.length; i++) {
    const c = text[i];
    if (quoted) {
      if (c === '"' && text[i + 1] === '"') { field += '"'; i++; }
      else if (c === '"') quoted = false;
      else field += c;
    } else if (c === '"' && field === '') quoted = true;
    else if (c === ',') { row.push(field); field = ''; }
    else if (c === '\n' || c === '\r') {
      if (c === '\r' && text[i + 1] === '\n') i++;
      row.push(field); rows.push(row); row = []; field = '';
    } else field += c;
  }
  if (quoted) throw new UnclosedQuote('A quoted value is not closed');
  if (field !== '' || row.length) { row.push(field); rows.push(row); }
  return rows.filter(r => r.some(v => v.trim() !== ''));
}

// Indian mobile numbers to +91XXXXXXXXXX. Accepts spaces, dashes, brackets, a +91 / 91 / 0 prefix.
export function normalizePhone(raw: string): string | null {
  const digits = raw.replace(/[\s\-().]/g, '');
  const m = digits.match(/^(?:\+?91|0)?([6-9]\d{9})$/);
  return m ? `+91${m[1]}` : null;
}

const key = (s: string) => s.toLowerCase().replace(/[\s_.-]+/g, ' ').trim();
// Route and stop names match ignoring case, spacing and punctuation ("Park Gate" = "park-gate").
export const nameKey = (s: string) => s.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
// The student key. Roll numbers restart in every class in most Indian schools, so the admission
// number is the key when the file has one; otherwise class, section and roll together ("6-A-12").
const ADMISSION = new Set(['admission number', 'admission no', 'adm no', 'admission id', 'sr no', 'scholar number', 'scholar no', 'student number']);
const ROLL = new Set(['roll', 'roll number', 'roll no', 'rollno', 'roster number']);
const CLASS = new Set(['class', 'grade', 'std', 'standard']);
const SECTION = new Set(['section', 'sec', 'division', 'div']);
const routeCol = (h: string) => h.match(/^route(?: (\d))?$/);
const stopCol = (h: string) => h.match(/^stop(?: (\d))?$/);
// Name and class are shown to the office, the crew and the child's own guardians (ADR 0017).
const NAME = new Set(['name', 'student name', 'student', 'full name', 'naam', 'child name']);
const CLASS_SECTION = new Set(['class section', 'class and section', 'class sec']);
export const MAX_NAME = 100, MAX_CLASS = 20;
const phoneCol = (h: string) => /^(?:guardian|parent|mother|father)? ?(?:phone|mobile)(?: \d)?$/.test(h);

export type Columns = { key: { admission: number } | { roll: number; cls: number | null; section: number | null };
  pairs: { route: number; stop: number }[]; phones: number[];
  // class: one class-section column, or the class and section columns joined ("6-A").
  name: number | null; cls: { both: number } | { cls: number | null; section: number | null } };

export function readHeader(header: string[]): Columns | RosterNote {
  if (header.length > MAX_COLUMNS) return note('tooManyColumns', { max: MAX_COLUMNS });
  const h = header.map(key);
  const dup = h.findIndex((x, i) => x !== '' && h.indexOf(x) !== i);
  if (dup >= 0) return note('duplicateColumn', { column: header[dup].trim() });
  const admission = h.findIndex(x => ADMISSION.has(x));
  const roll = h.findIndex(x => ROLL.has(x));
  const at = (set: Set<string>) => { const i = h.findIndex(x => set.has(x)); return i < 0 ? null : i; };
  if (admission < 0 && roll < 0) return note('noKeyColumn');
  const studentKey: Columns['key'] = admission >= 0 ? { admission } : { roll, cls: at(CLASS), section: at(SECTION) };
  const pairs: Columns['pairs'] = [];
  for (let i = 0; i < h.length; i++) {
    const r = routeCol(h[i]);
    if (!r) continue;
    const stop = h.findIndex(x => { const s = stopCol(x); return !!s && (s[1] ?? '') === (r[1] ?? ''); });
    if (stop < 0) return note('stopColumnMissing', { column: header[i].trim() });
    pairs.push({ route: i, stop });
  }
  const orphan = h.findIndex((x, i) => stopCol(x) && !pairs.some(p => p.stop === i));
  if (orphan >= 0) return note('routeColumnMissing', { column: header[orphan].trim() });
  const phones = h.flatMap((x, i) => (phoneCol(x) ? [i] : []));
  if (phones.length > MAX_PHONES) return note('tooManyPhoneColumns', { max: MAX_PHONES });
  const both = at(CLASS_SECTION);
  return { key: studentKey, pairs, phones, name: at(NAME), cls: both !== null ? { both } : { cls: at(CLASS), section: at(SECTION) } };
}

export type KeyType = 'admission' | 'class_roll' | 'roll';
export const keyTypeOf = (c: Columns): KeyType => ('admission' in c.key ? 'admission' : c.key.cls !== null ? 'class_roll' : 'roll');

export type Existing = {
  rosterKey: KeyType | null; // fixed by the school's first import
  students: Map<string, string>; // roll number -> student id
  routes: Map<string, { id: string; stops: Map<string, string> } | 'ambiguous'>; // lower name -> route
  stops: Map<string, string>; // `${studentId}|${routeId}` -> stop id
  phones: Map<string, Set<string>>; // student id -> contact phones
  details: Map<string, { name: string | null; class: string | null }>; // student id -> name and class
};

export type RowAction = 'create' | 'update' | 'unchanged' | 'error';
// roll: the student's key in Traqbus (admission number, or class-section-roll).
// errors, warnings and changes are English; notes holds the same messages as codes, in order.
// name and class: the values the row sets, or null where the cell is blank (the stored value stays).
export type RowReport = { line: number; roll: string; name: string | null; class: string | null; action: RowAction; errors: string[]; warnings: string[]; changes: string[];
  notes: { errors: RosterNote[]; warnings: RosterNote[]; changes: RosterNote[] } };
type Kind = 'errors' | 'warnings' | 'changes';
const add = (r: RowReport, kind: Kind, n: RosterNote, first = false) => {
  const text = rosterText(n, 'en');
  if (first) { r[kind].unshift(text); r.notes[kind].unshift(n); } else { r[kind].push(text); r.notes[kind].push(n); }
};
export type PlannedRow = { roll: string; studentId: string | null; name: string | null; cls: string | null; stops: { routeId: string; stopId: string }[]; phones: string[] | null };
export type Plan = { rows: RowReport[]; apply: PlannedRow[]; summary: Record<RowAction, number>; notInFile: number; phonesRemoved: number;
  keyType?: KeyType; fileError?: string; fileErrorNote?: RosterNote };

export function planImport(text: string, existing: Existing): Plan {
  const empty = { create: 0, update: 0, unchanged: 0, error: 0 };
  const fail = (n: RosterNote, keyType?: KeyType): Plan => ({ rows: [], apply: [], summary: empty, notInFile: 0, phonesRemoved: 0,
    ...(keyType ? { keyType } : {}), fileError: rosterText(n, 'en'), fileErrorNote: n });
  let table: string[][];
  try { table = parseCsv(text); } catch (e) { if (e instanceof UnclosedQuote) return fail(note('quoteNotClosed')); throw e; }
  if (table.length < 2) return fail(note('noRows'));
  if (table.length - 1 > MAX_ROWS) return fail(note('tooManyRows', { max: MAX_ROWS }));
  const cols = readHeader(table[0]);
  if ('code' in cols) return fail(cols);
  const keyType = keyTypeOf(cols);
  if (existing.rosterKey && existing.rosterKey !== keyType) return fail(note('keyMismatch', { was: existing.rosterKey, now: keyType }), keyType);

  const k = cols.key;
  // The student key for a row, or why it has none.
  const studentKeyOf = (r: string[]): { key: string } | { error: RosterNote } => {
    const cell = (c: number | null) => (c === null ? '' : (r[c] ?? '').trim());
    if ('admission' in k) { const v = cell(k.admission); return v ? { key: v } : { error: note('admissionEmpty') }; }
    const roll = cell(k.roll), cls = cell(k.cls), sec = cell(k.section);
    if (!roll) return { error: note('rollEmpty') };
    if (k.cls !== null && !cls) return { error: note('classEmpty') };
    // "-" joins the parts, so it cannot appear inside them (else "6","","A-12" = "6","A","12").
    if ([cls, sec, roll].some(v => v.includes('-'))) return { error: note('dashInKey') };
    return { key: [cls, sec, roll].filter(Boolean).join('-') };
  };
  const seen = new Map<string, number>();
  for (let i = 1; i < table.length; i++) {
    const s = studentKeyOf(table[i]);
    if ('key' in s) seen.set(s.key, (seen.get(s.key) ?? 0) + 1);
  }
  const rows: RowReport[] = [], apply: PlannedRow[] = [];
  let phonesRemoved = 0;
  for (let i = 1; i < table.length; i++) {
    const cell = (c: number) => (table[i][c] ?? '').trim();
    const sk = studentKeyOf(table[i]);
    const roll = 'key' in sk ? sk.key : '';
    const c = cols.cls;
    const name = cols.name === null ? '' : cell(cols.name);
    const cls = 'both' in c ? cell(c.both) : [c.cls, c.section].map(x => (x === null ? '' : cell(x))).filter(Boolean).join('-');
    const report: RowReport = { line: i + 1, roll, name: name || null, class: cls || null, action: 'unchanged', errors: [], warnings: [], changes: [],
      notes: { errors: [], warnings: [], changes: [] } };
    rows.push(report);
    if ('error' in sk) { add(report, 'errors', sk.error); report.action = 'error'; continue; }
    if (roll.length > 60) add(report, 'errors', note('keyTooLong'));
    // A key that a spreadsheet would run as a formula if the roster is ever exported again.
    if (/^[=+\-@\t\r]/.test(roll)) add(report, 'errors', note('formulaStart'));
    if ((seen.get(roll) ?? 0) > 1) add(report, 'errors', note('admission' in k ? 'duplicateAdmission' : 'duplicateClassRoll'));
    const studentId = existing.students.get(roll) ?? null;
    if (name.length > MAX_NAME) add(report, 'errors', note('nameTooLong', { max: MAX_NAME }));
    if (cls.length > MAX_CLASS) add(report, 'errors', note('classTooLong', { max: MAX_CLASS }));
    if ([name, cls].some(v => /^[=+\-@\t\r]/.test(v))) add(report, 'errors', note('formulaStartText'));
    // Control and direction-override characters could make a name read as a different child on screen.
    if ([roll, name, cls].some(v => /[\u0000-\u001f\u007f\u202a-\u202e\u2066-\u2069]/.test(v))) add(report, 'errors', note('hiddenChars'));
    const before = studentId ? existing.details.get(studentId) : undefined;
    if (name && name !== before?.name) add(report, 'changes', note('name', { name }));
    if (cls && cls !== before?.class) add(report, 'changes', note('class', { class: cls }));

    const stops: PlannedRow['stops'] = [];
    for (const pair of cols.pairs) {
      const routeName = cell(pair.route), stopName = cell(pair.stop);
      if (!routeName && !stopName) continue;
      if (!routeName || !stopName) { add(report, 'errors', note('routeStopPair')); continue; }
      const route = existing.routes.get(nameKey(routeName));
      if (!route) { add(report, 'errors', note('noRoute', { route: routeName })); continue; }
      if (route === 'ambiguous') { add(report, 'errors', note('ambiguousRoute', { route: routeName })); continue; }
      const stopId = route.stops.get(nameKey(stopName));
      if (!stopId) { add(report, 'errors', note('noStop', { route: routeName, stop: stopName })); continue; }
      if (stops.some(s => s.routeId === route.id)) { add(report, 'errors', note('routeTwice', { route: routeName })); continue; }
      stops.push({ routeId: route.id, stopId });
      if (!studentId || existing.stops.get(`${studentId}|${route.id}`) !== stopId) add(report, 'changes', note('stop', { route: routeName, stop: stopName }));
    }

    let phones: string[] | null = null;
    if (cols.phones.length) {
      phones = [];
      for (const c of cols.phones) {
        const raw = cell(c);
        if (!raw) continue;
        const phone = normalizePhone(raw);
        // A landline or a typo skips that number, not the student: invitations go by SMS to mobiles.
        if (!phone) add(report, 'warnings', note('phoneSkipped', { raw }));
        else if (!phones.includes(phone)) phones.push(phone);
      }
      // No usable number in the row: keep the student's contacts as they are. A blank cell never
      // deletes (a partial sheet must not wipe phones); listing new numbers replaces the old ones.
      if (!phones.length) phones = null;
    }
    if (phones) {
      const before = studentId ? existing.phones.get(studentId) ?? new Set() : new Set<string>();
      const added = phones.filter(p => !before.has(p)).length;
      const removed = [...before].filter(p => !phones!.includes(p)).length;
      if (added) add(report, 'changes', note(added === 1 ? 'phonesAdded.one' : 'phonesAdded.many', { n: added }));
      if (removed) add(report, 'changes', note(removed === 1 ? 'phonesRemoved.one' : 'phonesRemoved.many', { n: removed }));
      phonesRemoved += removed;
    }

    if (report.errors.length) { report.action = 'error'; report.changes = []; report.notes.changes = []; continue; }
    report.action = !studentId ? 'create' : report.changes.length ? 'update' : 'unchanged';
    if (!studentId) add(report, 'changes', note('newStudent'), true);
    apply.push({ roll, studentId, name: name || null, cls: cls || null, stops, phones });
  }
  const summary = { ...empty };
  for (const r of rows) summary[r.action]++;
  // A large file that matches none of a large existing roster is almost always a format slip
  // (Excel dropping leading zeros, a different numbering), not a new school year of new children.
  if (existing.students.size >= 20 && rows.length >= 20 && summary.update + summary.unchanged === 0) {
    const matched = rows.filter(r => existing.students.has(r.roll)).length;
    if (matched === 0) {
      return fail(note('noneMatch'), keyType);
    }
  }
  const inFile = new Set(rows.map(r => r.roll));
  const notInFile = [...existing.students.keys()].filter(r => !inFile.has(r)).length;
  return { rows, apply, summary, notInFile, phonesRemoved, keyType };
}
