// Roster CSV import (#116, ADR 0013): choose a file, read the report, then apply. Nothing changes
// until Apply, and Apply writes only if every row is valid, so a half-imported roster cannot happen.
import { useState } from 'react';
import { importRoster, type ImportReport, type Identity } from './api.ts';

const TEMPLATE = 'admission number,route,stop,route 2,stop 2,parent phone,parent phone 2\nA1024,Morning,Park Gate,Evening,Park Gate,98765 43210,\n';
const templateHref = 'data:text/csv;charset=utf-8,' + encodeURIComponent(TEMPLATE);
const MAX_BYTES = 2_000_000;
const readText = (file: File) => new Promise<string>((resolve, reject) => {
  const reader = new FileReader();
  reader.onload = () => resolve(String(reader.result));
  reader.onerror = () => reject(reader.error);
  reader.readAsText(file, 'utf-8');
});

export function ImportPanel({ identity, onImported }: { identity: Identity; onImported: () => void }) {
  const [csv, setCsv] = useState<{ name: string; text: string } | null>(null);
  const [report, setReport] = useState<ImportReport | null>(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');

  async function choose(file: File | undefined) {
    setReport(null); setMessage(''); setCsv(null);
    if (!file) return;
    let text: string;
    try { text = await readText(file); } catch { setMessage('Could not read the file.'); return; }
    if (file.size > MAX_BYTES) { setMessage('The file is larger than 2 MB. Split it into smaller files.'); return; }
    setCsv({ name: file.name, text });
    await run(text, false);
  }

  async function run(text: string, apply: boolean, planHash?: string) {
    setBusy(true); setMessage('');
    try {
      const result = await importRoster(identity, text, apply, planHash);
      setReport(result);
      if (apply && result.applied) {
        setMessage(`Imported. ${result.summary.create} added, ${result.summary.update} updated.`);
        onImported();
      } else if (apply) setMessage('Nothing was imported. Fix the rows below and choose the file again.');
    } catch (error) {
      const body = (error as { body?: { error?: string } }).body;
      setMessage(body?.error ?? 'Could not reach Traqbus. Try again.');
    } finally {
      setBusy(false);
    }
  }

  const s = report?.summary;
  const problems = report?.rows.filter(r => r.action === 'error') ?? [];
  const changes = report?.rows.filter(r => r.action === 'create' || r.action === 'update') ?? [];
  const warned = report?.rows.filter(r => r.action !== 'error' && r.warnings.length) ?? [];
  const canApply = !!report && !report.applied && !report.fileError && s!.error === 0 && s!.create + s!.update > 0;

  return (
    <section aria-label="Import students" style={{ marginTop: 32 }}>
      <h2>Import students</h2>
      <p style={{ color: '#6b7280', marginTop: 0 }}>
        Upload a CSV with an admission number column. If you have no admission numbers, use class, section and roll number columns
        (roll numbers repeat across classes, so roll alone is not enough). Optional: route and stop (names as in Routes) and up to
        two parent mobile numbers. Students are matched on that number and never deleted. <a href={templateHref} download="traqbus-students.csv">Download a template</a>.
      </p>
      <label>CSV file <input type="file" accept=".csv,text/csv" disabled={busy} onChange={e => void choose(e.target.files?.[0])} /></label>
      {busy && <p role="status">Checking…</p>}
      {message && <p role="status" style={{ fontWeight: 600 }}>{message}</p>}
      {report?.fileError && <p role="alert" style={{ color: '#b91c1c' }}>{report.fileError}</p>}
      {report && !report.fileError && (
        <div>
          {report.keyType === 'class_roll' && (
            <p style={{ color: '#92400e' }}>Students are matched by class, section and roll number. These change every year:
              after promotions, import a fresh file for every class at once, and use admission numbers if your school has them.</p>
          )}
          <p>
            <strong>{csv?.name}</strong>: {s!.create} new, {s!.update} updated, {s!.unchanged} unchanged
            {s!.error > 0 && <>, <span style={{ color: '#b91c1c', fontWeight: 700 }}>{s!.error} with problems</span></>}.
            {report.phonesRemoved > 0 && <> <strong style={{ color: '#92400e' }}>{report.phonesRemoved} existing parent phone number{report.phonesRemoved === 1 ? '' : 's'} will be replaced.</strong></>}
            {report.notInFile > 0 && <> {report.notInFile} student{report.notInFile === 1 ? ' is' : 's are'} in Traqbus but not in this file; they are kept.</>}
          </p>
          {problems.length > 0 && (
            <>
              <h3 style={{ fontSize: 16, color: '#b91c1c' }}>Fix these rows, then choose the file again</h3>
              <table><thead><tr><th>Line</th><th>Student</th><th>Problem</th></tr></thead><tbody>
                {problems.slice(0, 200).map(r => <tr key={r.line}><td>{r.line}</td><td>{r.roll || '(empty)'}</td><td>{r.errors.join(' ')}</td></tr>)}
              </tbody></table>
              {problems.length > 200 && <p>And {problems.length - 200} more.</p>}
            </>
          )}
          {problems.length === 0 && changes.length > 0 && (
            <>
              <h3 style={{ fontSize: 16 }}>What will change</h3>
              <table><thead><tr><th>Line</th><th>Student</th><th>Change</th></tr></thead><tbody>
                {changes.slice(0, 200).map(r => <tr key={r.line}><td>{r.line}</td><td>{r.roll}</td><td>{r.changes.join(', ')}</td></tr>)}
              </tbody></table>
              {changes.length > 200 && <p>And {changes.length - 200} more.</p>}
            </>
          )}
          {problems.length === 0 && warned.length > 0 && (
            <details>
              <summary>{warned.length} row{warned.length === 1 ? '' : 's'} with skipped phone numbers (the students still import)</summary>
              <ul>{warned.slice(0, 200).map(r => <li key={r.line}>Line {r.line}, {r.roll}: {r.warnings.join(' ')}</li>)}</ul>
            </details>
          )}
          {canApply && <button type="button" disabled={busy} onClick={() => csv && report && void run(csv.text, true, report.planHash)}>Import {s!.create + s!.update} student{s!.create + s!.update === 1 ? '' : 's'}</button>}
          {!canApply && !report.applied && problems.length === 0 && <p>Nothing to change.</p>}
        </div>
      )}
    </section>
  );
}
