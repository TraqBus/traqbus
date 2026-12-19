// Roster CSV import (#116, ADR 0013): choose a file, read the report, then apply. Nothing changes
// until Apply, and Apply writes only if every row is valid, so a half-imported roster cannot happen.
// The CSV column names stay English in every language: they are the file format.
import { useState } from 'react';
import { importRoster, type ImportReport, type Identity } from './api.ts';
import { rosterText, type RosterNote } from '../../../packages/i18n/src/roster.ts';
import { studentName } from '../../../packages/api-client/src/index.ts';
import { useLang } from './lang.tsx';
import { errorMsg, msg, show, type Msg } from './messages.ts';

const TEMPLATE = 'admission number,student name,class,section,route,stop,route 2,stop 2,parent phone,parent phone 2\nA1024,Asha Verma,6,A,Morning,Park Gate,Evening,Park Gate,98765 43210,\n';
const templateHref = 'data:text/csv;charset=utf-8,' + encodeURIComponent(TEMPLATE);
const MAX_BYTES = 2_000_000;
const readText = (file: File) => new Promise<string>((resolve, reject) => {
  const reader = new FileReader();
  reader.onload = () => resolve(String(reader.result));
  reader.onerror = () => reject(reader.error);
  reader.readAsText(file, 'utf-8');
});

export function ImportPanel({ identity, onImported }: { identity: Identity; onImported: () => void }) {
  const { t, lang } = useLang();
  const [csv, setCsv] = useState<{ name: string; text: string } | null>(null);
  const [report, setReport] = useState<ImportReport | null>(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<Msg | null>(null);
  // The report's messages in the reader's language; the English strings are the fallback for a
  // server without codes.
  const say = (r: ImportReport['rows'][number], kind: 'errors' | 'warnings' | 'changes') =>
    r.notes ? r.notes[kind].map(n => rosterText(n as RosterNote, lang)) : r[kind];
  const fileError = report?.fileErrorNote ? rosterText(report.fileErrorNote as RosterNote, lang) : report?.fileError;

  async function choose(file: File | undefined) {
    setReport(null); setMessage(null); setCsv(null);
    if (!file) return;
    let text: string;
    try { text = await readText(file); } catch { setMessage(msg('import.readFailed')); return; }
    if (file.size > MAX_BYTES) { setMessage(msg('import.tooLarge')); return; }
    setCsv({ name: file.name, text });
    await run(text, false);
  }

  async function run(text: string, apply: boolean, planHash?: string) {
    setBusy(true); setMessage(null);
    try {
      const result = await importRoster(identity, text, apply, planHash);
      setReport(result);
      if (apply && result.applied) {
        setMessage(msg('import.done', { create: result.summary.create, update: result.summary.update }));
        onImported();
      } else if (apply) setMessage(msg('import.notApplied'));
    } catch (error) {
      setMessage(errorMsg(error, 'import.changed'));
    } finally {
      setBusy(false);
    }
  }

  const s = report?.summary;
  const problems = report?.rows.filter(r => r.action === 'error') ?? [];
  const changes = report?.rows.filter(r => r.action === 'create' || r.action === 'update') ?? [];
  const warned = report?.rows.filter(r => r.action !== 'error' && r.warnings.length) ?? [];
  const canApply = !!report && !report.applied && !report.fileError && s!.error === 0 && s!.create + s!.update > 0;
  const toImport = s ? s.create + s.update : 0;

  return (
    <section aria-label={t('import.title')} style={{ marginTop: 32 }}>
      <h2>{t('import.title')}</h2>
      <p style={{ color: 'var(--muted)', marginTop: 0 }}>
        {t('import.help')} <a href={templateHref} download="traqbus-students.csv">{t('import.template')}</a>
      </p>
      <label className="field">{t('import.file')} <input type="file" accept=".csv,text/csv" disabled={busy} onChange={e => void choose(e.target.files?.[0])} /></label>
      {busy && <p role="status">{t('import.checking')}</p>}
      {message && <p role="status" style={{ fontWeight: 600 }}>{show(t, message)}</p>}
      {fileError && <p role="alert" style={{ color: 'var(--bad)' }}>{fileError}</p>}
      {report && !report.fileError && (
        <div>
          {report.keyType === 'class_roll' && <p style={{ color: 'var(--warn)' }}>{t('import.classRollWarning')}</p>}
          <p>
            <strong>{csv?.name}</strong>: {t('import.summary', { create: s!.create, update: s!.update, unchanged: s!.unchanged })}
            {s!.error > 0 && <> <span style={{ color: 'var(--bad)', fontWeight: 700 }}>{t('import.withProblems', { n: s!.error })}</span></>}
            {report.phonesRemoved > 0 && <> <strong style={{ color: 'var(--warn)' }}>{t(report.phonesRemoved === 1 ? 'import.phonesRemoved.one' : 'import.phonesRemoved.many', { n: report.phonesRemoved })}</strong></>}
            {report.notInFile > 0 && <> {t(report.notInFile === 1 ? 'import.notInFile.one' : 'import.notInFile.many', { n: report.notInFile })}</>}
          </p>
          {problems.length > 0 && (
            <>
              <h3 style={{ fontSize: 16, color: 'var(--bad)' }}>{t('import.fixRows')}</h3>
              <table><thead><tr><th>{t('import.line')}</th><th>{t('import.student')}</th><th>{t('import.problem')}</th></tr></thead><tbody>
                {problems.slice(0, 200).map(r => <tr key={r.line}><td>{r.line}</td><td>{r.roll || t('import.empty')} {studentName(r)}</td><td>{say(r, 'errors').join(' ')}</td></tr>)}
              </tbody></table>
              {problems.length > 200 && <p>{t('import.more', { n: problems.length - 200 })}</p>}
            </>
          )}
          {problems.length === 0 && changes.length > 0 && (
            <>
              <h3 style={{ fontSize: 16 }}>{t('import.whatChanges')}</h3>
              <table><thead><tr><th>{t('import.line')}</th><th>{t('import.student')}</th><th>{t('import.change')}</th></tr></thead><tbody>
                {changes.slice(0, 200).map(r => <tr key={r.line}><td>{r.line}</td><td>{r.roll} {studentName(r)}</td><td>{say(r, 'changes').join(', ')}</td></tr>)}
              </tbody></table>
              {changes.length > 200 && <p>{t('import.more', { n: changes.length - 200 })}</p>}
            </>
          )}
          {problems.length === 0 && warned.length > 0 && (
            <details>
              <summary>{t(warned.length === 1 ? 'import.warned.one' : 'import.warned.many', { n: warned.length })}</summary>
              <ul>{warned.slice(0, 200).map(r => <li key={r.line}>{t('import.warningLine', { line: r.line, roll: r.roll, text: say(r, 'warnings').join(' ') })}</li>)}</ul>
            </details>
          )}
          {canApply && <button type="button" disabled={busy} onClick={() => csv && report && void run(csv.text, true, report.planHash)}>{t(toImport === 1 ? 'import.apply.one' : 'import.apply.many', { n: toImport })}</button>}
          {!canApply && !report.applied && problems.length === 0 && <p>{t('import.nothing')}</p>}
        </div>
      )}
    </section>
  );
}
