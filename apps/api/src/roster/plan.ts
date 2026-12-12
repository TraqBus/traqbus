// Roster CSV import (#116, ADR 0013): parsing and planning, with no database. The plan says what
// each row will do, so the dispatcher sees a report before anything changes, and the same file
// imported twice changes nothing the second time.

export const MAX_ROWS = 5000;
export const MAX_PHONES = 2;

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
const ROLL = new Set(['roll', 'roll number', 'roll no', 'rollno', 'roster number', 'admission number', 'admission no']);
const routeCol = (h: string) => h.match(/^route(?: (\d))?$/);
const stopCol = (h: string) => h.match(/^stop(?: (\d))?$/);
const phoneCol = (h: string) => /^(?:guardian|parent|mother|father)? ?(?:phone|mobile)(?: \d)?$/.test(h);

export type Columns = { roll: number; pairs: { route: number; stop: number }[]; phones: number[] };

export function readHeader(header: string[]): Columns | string {
  const h = header.map(key);
  const roll = h.findIndex(x => ROLL.has(x));
  if (roll < 0) return 'Add a "roll number" column.';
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
  return { roll, pairs, phones };
}

export type Existing = {
  students: Map<string, string>; // roll number -> student id
  routes: Map<string, { id: string; stops: Map<string, string> } | 'ambiguous'>; // lower name -> route
  stops: Map<string, string>; // `${studentId}|${routeId}` -> stop id
  phones: Map<string, Set<string>>; // student id -> contact phones
};

export type RowAction = 'create' | 'update' | 'unchanged' | 'error';
export type RowReport = { line: number; roll: string; action: RowAction; errors: string[]; changes: string[] };
export type PlannedRow = { roll: string; studentId: string | null; stops: { routeId: string; stopId: string }[]; phones: string[] | null };
export type Plan = { rows: RowReport[]; apply: PlannedRow[]; summary: Record<RowAction, number>; notInFile: number; fileError?: string };

export function planImport(text: string, existing: Existing): Plan {
  const empty = { create: 0, update: 0, unchanged: 0, error: 0 };
  let table: string[][];
  try { table = parseCsv(text); } catch (e) { return { rows: [], apply: [], summary: empty, notInFile: 0, fileError: (e as Error).message }; }
  if (table.length < 2) return { rows: [], apply: [], summary: empty, notInFile: 0, fileError: 'The file has no student rows.' };
  if (table.length - 1 > MAX_ROWS) return { rows: [], apply: [], summary: empty, notInFile: 0, fileError: `At most ${MAX_ROWS} students per file.` };
  const cols = readHeader(table[0]);
  if (typeof cols === 'string') return { rows: [], apply: [], summary: empty, notInFile: 0, fileError: cols };

  const seen = new Map<string, number>();
  for (let i = 1; i < table.length; i++) {
    const roll = (table[i][cols.roll] ?? '').trim();
    if (roll) seen.set(roll, (seen.get(roll) ?? 0) + 1);
  }
  const rows: RowReport[] = [], apply: PlannedRow[] = [];
  for (let i = 1; i < table.length; i++) {
    const cell = (c: number) => (table[i][c] ?? '').trim();
    const roll = cell(cols.roll);
    const report: RowReport = { line: i + 1, roll, action: 'unchanged', errors: [], changes: [] };
    rows.push(report);
    if (!roll) { report.errors.push('Roll number is empty.'); report.action = 'error'; continue; }
    if (roll.length > 40) report.errors.push('Roll number is longer than 40 characters.');
    if ((seen.get(roll) ?? 0) > 1) report.errors.push('This roll number appears more than once in the file.');
    const studentId = existing.students.get(roll) ?? null;

    const stops: PlannedRow['stops'] = [];
    for (const pair of cols.pairs) {
      const routeName = cell(pair.route), stopName = cell(pair.stop);
      if (!routeName && !stopName) continue;
      if (!routeName || !stopName) { report.errors.push('Give both the route and the stop, or neither.'); continue; }
      const route = existing.routes.get(routeName.toLowerCase());
      if (!route) { report.errors.push(`No route named "${routeName}". Add it in Routes first.`); continue; }
      if (route === 'ambiguous') { report.errors.push(`Two routes are named "${routeName}". Rename one.`); continue; }
      const stopId = route.stops.get(stopName.toLowerCase());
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
        if (!phone) report.errors.push(`"${raw}" is not a 10-digit Indian mobile number.`);
        else if (!phones.includes(phone)) phones.push(phone);
      }
      const before = studentId ? existing.phones.get(studentId) ?? new Set() : new Set<string>();
      const added = phones.filter(p => !before.has(p)).length;
      const removed = [...before].filter(p => !phones!.includes(p)).length;
      if (added) report.changes.push(`${added} guardian phone${added === 1 ? '' : 's'} added`);
      if (removed) report.changes.push(`${removed} guardian phone${removed === 1 ? '' : 's'} removed`);
    }

    if (report.errors.length) { report.action = 'error'; report.changes = []; continue; }
    report.action = !studentId ? 'create' : report.changes.length ? 'update' : 'unchanged';
    if (!studentId) report.changes.unshift('New student');
    apply.push({ roll, studentId, stops, phones });
  }
  const summary = { ...empty };
  for (const r of rows) summary[r.action]++;
  const inFile = new Set(rows.map(r => r.roll));
  const notInFile = [...existing.students.keys()].filter(r => !inFile.has(r)).length;
  return { rows, apply, summary, notInFile };
}
