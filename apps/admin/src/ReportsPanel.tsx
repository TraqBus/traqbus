// Reports (ADR 0018): pick one and a range of days, read the table, save it as CSV for Excel.
import { useState } from 'react';
import { EXPORT_KINDS, REPORT_KINDS } from '../../../packages/api-client/src/index.ts';
import { schoolToday } from '../../../packages/api-client/src/service-date.ts';
import { admin, type AdminKey } from '../../../packages/i18n/src/admin.ts';
import { ops, type Identity, type Report, type ReportKind } from './api.ts';
import { downloadCsv } from './compliance-export.ts';
import { useLang } from './lang.tsx';
import { errorMsg, show, type Msg } from './messages.ts';

const CODED = ['mark', 'kind', 'status', 'category', 'active']; // columns whose values are codes with a translation
const SHOW = 200;

export function ReportsPanel({ identity }: { identity: Identity }) {
  const { t } = useLang();
  const [kind, setKind] = useState<ReportKind>('trips');
  const [from, setFrom] = useState(() => schoolToday().slice(0, 8) + '01');
  const [to, setTo] = useState(schoolToday);
  const [shown, setShown] = useState<{ report: Report; kind: ReportKind; from: string; to: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<Msg | null>(null);
  const dated = !(EXPORT_KINDS as readonly string[]).includes(kind);
  const cell = (column: string, value: string | number | null) => {
    const key = `reports.value.${value}`;
    return CODED.includes(column) && key in admin.en ? t(key as AdminKey) : value;
  };
  const heads = shown?.report.columns.map(c => t(`reports.col.${c}` as AdminKey)) ?? [];
  const rows = shown?.report.rows.map(r => shown.report.columns.map(c => cell(c, r[c]))) ?? [];
  async function load() {
    setBusy(true); setError(null);
    try { setShown({ report: await ops.getReport(identity, kind, from, to), kind, from, to }); } catch (e) { setError(errorMsg(e)); } finally { setBusy(false); }
  }
  return (
    <section aria-label={t('reports.title')}>
      <h2>{t('reports.title')}</h2>
      <form onSubmit={e => { e.preventDefault(); void load(); }}>
        <label>{t('reports.kind')} <select value={kind} onChange={e => setKind(e.target.value as ReportKind)}>
          <optgroup label={t('reports.group.dates')}>{REPORT_KINDS.map(k => <option key={k} value={k}>{t(`reports.${k}`)}</option>)}</optgroup>
          <optgroup label={t('reports.group.lists')}>{EXPORT_KINDS.map(k => <option key={k} value={k}>{t(`reports.${k}`)}</option>)}</optgroup></select></label>
        {dated && <><label>{t('reports.from')} <input type="date" value={from} max={to} required onChange={e => setFrom(e.target.value)} /></label>
        <label>{t('reports.to')} <input type="date" value={to} min={from} required onChange={e => setTo(e.target.value)} /></label></>}
        <button type="submit" disabled={busy}>{t(busy ? 'status.loading' : 'reports.show')}</button>
      </form>
      {dated && <small>{t('reports.hint')}</small>}
      {error && <p role="alert">{show(t, error)}</p>}
      {shown && (rows.length === 0 ? <p className="empty" role="status">{t('reports.none')}</p> : <>
        <p role="status">{t('reports.count', { n: rows.length })} {shown.report.truncated && t('reports.truncated')}{' '}
          <button type="button" onClick={() => downloadCsv(`traqbus-${shown.kind}-${shown.from}-${shown.to}.csv`, [heads, ...rows])}>{t('reports.save')}</button></p>
        <div className="scroll" tabIndex={0} role="region" aria-label={t(`reports.${shown.kind}`)}><table>
          <thead><tr>{heads.map(h => <th key={h}>{h}</th>)}</tr></thead>
          <tbody>{rows.slice(0, SHOW).map((r, i) => <tr key={i}>{r.map((v, j) => <td key={j}>{v ?? '-'}</td>)}</tr>)}</tbody>
        </table></div>
        {rows.length > SHOW && <p className="muted">{t('reports.more', { n: SHOW })}</p>}
      </>)}
    </section>
  );
}
