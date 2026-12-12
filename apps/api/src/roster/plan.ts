// Roster CSV import (#116, ADR 0013): parsing and planning, with no database. The plan says what
// each row will do, so the dispatcher sees a report before anything changes, and the same file
// imported twice changes nothing the second time.

export const MAX_ROWS = 5000;
export const MAX_PHONES = 2;
// A real roster has a handful of columns. The cap also keeps header matching cheap.
export const MAX_COLUMNS = 32;

// RFC 4180: commas, double quotes ("" is a quote), CR/LF line ends, a UTF-8 BOM (Excel adds one).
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
  if (quoted) throw new Error('A quoted value is not closed');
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
const phoneCol = (h: string) => /^(?:guardian|parent|mother|father)? ?(?:phone|mobile)(?: \d)?$/.test(h);

export type Columns = { key: { admission: number } | { roll: number; cls: number | null; section: number | null };
  pairs: { route: number; stop: number }[]; phones: number[] };

export function readHeader(header: string[]): Columns | string {
  if (header.length > MAX_COLUMNS) return `At most ${MAX_COLUMNS} columns. Remove the columns Traqbus does not use.`;
  const h = header.map(key);
  const dup = h.findIndex((x, i) => x !== '' && h.indexOf(x) !== i);
  if (dup >= 0) return `Column "${header[dup].trim()}" appears twice.`;
  const admission = h.findIndex(x => ADMISSION.has(x));
  const roll = h.findIndex(x => ROLL.has(x));
  const at = (set: Set<string>) => { const i = h.findIndex(x => set.has(x)); return i < 0 ? null : i; };
  if (admission < 0 && roll < 0) return 'Add an "admission number" column (or "class", "section" and "roll number").';
  const studentKey: Columns['key'] = admission >= 0 ? { admission } : { roll, cls: at(CLASS), section: at(SECTION) };
  const pairs: Columns['pairs'] = [];
  for (let i = 0; i < h.length; i++) {
    const r = routeCol(h[i]);
    if (!r) continue;
    const stop = h.findIndex(x => { const s = stopCol(x); return !!s && (s[1] ?? '') === (r[1] ?? ''); });
    if (stop < 0) return `Column "${header[i].trim()}" needs a matching stop column.`;
    pairs.push({ route: i, stop });
  }
  const orphan = h.findIndex((x, i) => stopCol(x) && !pairs.some(p => p.stop === i));
  if (orphan >= 0) return `Column "${header[orphan].trim()}" needs a matching route column.`;
  const phones = h.flatMap((x, i) => (phoneCol(x) ? [i] : []));
  if (phones.length > MAX_PHONES) return `At most ${MAX_PHONES} phone columns.`;
  return { key: studentKey, pairs, phones };
}

export type KeyType = 'admission' | 'class_roll' | 'roll';
export const keyTypeOf = (c: Columns): KeyType => ('admission' in c.key ? 'admission' : c.key.cls !== null ? 'class_roll' : 'roll');
const KEY_NAME: Record<KeyType, string> = { admission: 'admission number', class_roll: 'class, section and roll number', roll: 'roll number' };

export type Existing = {
  rosterKey: KeyType | null; // fixed by the school's first import
  students: Map<string, string>; // roll number -> student id
  routes: Map<string, { id: string; stops: Map<string, string> } | 'ambiguous'>; // lower name -> route
  stops: Map<string, string>; // `${studentId}|${routeId}` -> stop id
  phones: Map<string, Set<string>>; // student id -> contact phones
};

export type RowAction = 'create' | 'update' | 'unchanged' | 'error';
// roll: the student's key in Traqbus (admission number, or class-section-roll).
export type RowReport = { line: number; roll: string; action: RowAction; errors: string[]; warnings: string[]; changes: string[] };
export type PlannedRow = { roll: string; studentId: string | null; stops: { routeId: string; stopId: string }[]; phones: string[] | null };
export type Plan = { rows: RowReport[]; apply: PlannedRow[]; summary: Record<RowAction, number>; notInFile: number; phonesRemoved: number;
  keyType?: KeyType; fileError?: string };

export function planImport(text: string, existing: Existing): Plan {
  const empty = { create: 0, update: 0, unchanged: 0, error: 0 };
  let table: string[][];
  try { table = parseCsv(text); } catch (e) { return { rows: [], apply: [], summary: empty, notInFile: 0, phonesRemoved: 0, fileError: (e as Error).message }; }
  if (table.length < 2) return { rows: [], apply: [], summary: empty, notInFile: 0, phonesRemoved: 0, fileError: 'The file has no student rows.' };
  if (table.length - 1 > MAX_ROWS) return { rows: [], apply: [], summary: empty, notInFile: 0, phonesRemoved: 0, fileError: `At most ${MAX_ROWS} students per file.` };
  const cols = readHeader(table[0]);
  if (typeof cols === 'string') return { rows: [], apply: [], summary: empty, notInFile: 0, phonesRemoved: 0, fileError: cols };
  const keyType = keyTypeOf(cols);
  if (existing.rosterKey && existing.rosterKey !== keyType) {
    return { rows: [], apply: [], summary: empty, notInFile: 0, phonesRemoved: 0, keyType, fileError:
      `This school's students are matched by ${KEY_NAME[existing.rosterKey]}, but this file uses ${KEY_NAME[keyType]}. ` +
      `Every student would look new. Use the same columns as before, or ask Traqbus support to switch.` };
  }

  const k = cols.key;
  // The student key for a row, or why it has none.
  const studentKeyOf = (r: string[]): { key: string } | { error: string } => {
    const cell = (c: number | null) => (c === null ? '' : (r[c] ?? '').trim());
    if ('admission' in k) { const v = cell(k.admission); return v ? { key: v } : { error: 'Admission number is empty.' }; }
    const roll = cell(k.roll), cls = cell(k.cls), sec = cell(k.section);
    if (!roll) return { error: 'Roll number is empty.' };
    if (k.cls !== null && !cls) return { error: 'Class is empty.' };
    // "-" joins the parts, so it cannot appear inside them (else "6","","A-12" = "6","A","12").
    if ([cls, sec, roll].some(v => v.includes('-'))) return { error: 'Class, section and roll number cannot contain "-".' };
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
    const report: RowReport = { line: i + 1, roll, action: 'unchanged', errors: [], warnings: [], changes: [] };
    rows.push(report);
    if ('error' in sk) { report.errors.push(sk.error); report.action = 'error'; continue; }
    if (roll.length > 60) report.errors.push('The student number is longer than 60 characters.');
    // A key that a spreadsheet would run as a formula if the roster is ever exported again.
    if (/^[=+\-@\t\r]/.test(roll)) report.errors.push('The student number cannot start with = + - or @.');
    if ((seen.get(roll) ?? 0) > 1) report.errors.push('admission' in k ? 'This admission number appears more than once in the file.'
      : 'This class, section and roll number appear more than once in the file.');
    const studentId = existing.students.get(roll) ?? null;

    const stops: PlannedRow['stops'] = [];
    for (const pair of cols.pairs) {
      const routeName = cell(pair.route), stopName = cell(pair.stop);
      if (!routeName && !stopName) continue;
      if (!routeName || !stopName) { report.errors.push('Give both the route and the stop, or neither.'); continue; }
      const route = existing.routes.get(nameKey(routeName));
      if (!route) { report.errors.push(`No route named "${routeName}". Add it in Routes first.`); continue; }
      if (route === 'ambiguous') { report.errors.push(`Two routes are named "${routeName}". Rename one.`); continue; }
      const stopId = route.stops.get(nameKey(stopName));
      if (!stopId) { report.errors.push(`Route "${routeName}" has no stop named "${stopName}".`); continue; }
      if (stops.some(s => s.routeId === route.id)) { report.errors.push(`Route "${routeName}" is given twice.`); continue; }
      stops.push({ routeId: route.id, stopId });
      if (!studentId || existing.stops.get(`${studentId}|${route.id}`) !== stopId) report.changes.push(`${routeName}: ${stopName}`);
    }

    let phones: string[] | null = null;
    if (cols.phones.length) {
      phones = [];
      for (const c of cols.phones) {
        const raw = cell(c);
        if (!raw) continue;
        const phone = normalizePhone(raw);
        // A landline or a typo skips that number, not the student: invitations go by SMS to mobiles.
        if (!phone) report.warnings.push(`Skipped "${raw}": not a 10-digit Indian mobile number.`);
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
      if (added) report.changes.push(`${added} guardian phone${added === 1 ? '' : 's'} added`);
      if (removed) report.changes.push(`${removed} guardian phone${removed === 1 ? '' : 's'} removed`);
      phonesRemoved += removed;
    }

    if (report.errors.length) { report.action = 'error'; report.changes = []; continue; }
    report.action = !studentId ? 'create' : report.changes.length ? 'update' : 'unchanged';
    if (!studentId) report.changes.unshift('New student');
    apply.push({ roll, studentId, stops, phones });
  }
  const summary = { ...empty };
  for (const r of rows) summary[r.action]++;
  // A large file that matches none of a large existing roster is almost always a format slip
  // (Excel dropping leading zeros, a different numbering), not a new school year of new children.
  if (existing.students.size >= 20 && rows.length >= 20 && summary.update + summary.unchanged === 0) {
    const matched = rows.filter(r => existing.students.has(r.roll)).length;
    if (matched === 0) {
      return { rows: [], apply: [], summary: empty, notInFile: 0, phonesRemoved: 0, keyType, fileError:
        'None of the students in this file match the students already in Traqbus. Check the numbers: spreadsheets often drop leading zeros (00123 becomes 123). Ask Traqbus support if this really is a new roster.' };
    }
  }
  const inFile = new Set(rows.map(r => r.roll));
  const notInFile = [...existing.students.keys()].filter(r => !inFile.has(r)).length;
  return { rows, apply, summary, notInFile, phonesRemoved, keyType };
}
