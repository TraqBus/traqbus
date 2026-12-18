// Compliance (#99, ADR 0016). A table of every bus with its documents, driver and attendant:
// red when expired, amber when it expires within 30 days, with the status in words too so it
// does not rely on colour. Each save is a new revision on the server. CSV export for the school's
// own records or an inspector. When a VAHAN provider is configured (ADR 0016), the edit form can
// look the bus up and copy the register's expiry dates in; the dispatcher still saves. Below it, the monthly report (#128) to download or print on A4.
import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { DOCUMENT_KINDS, expiryStatus, indiaToday, previousMonth, type ExpiryStatus, type MonthlyReport, type ReportVehicle } from '../../../packages/api-client/src/compliance.ts';
import { locale, type Lang } from '../../../packages/i18n/src/index.ts';
import type { AdminKey } from '../../../packages/i18n/src/admin.ts';
import { complianceReport, listCompliance, verifyAuditLog, type ChainReport, saveCompliance, setSpeedLimit, vahanLookup, type ComplianceProfile, type DocumentKind, type Identity, type StaffRecord, type VahanRecord, type VehicleProfile } from './api.ts';
import { downloadCsv, profileRows, reportRows } from './compliance-export.ts';
import { useLang } from './lang.tsx';
import { errorMsg, msg, show, type Msg } from './messages.ts';

const TONE: Record<ExpiryStatus, { background?: string; color?: string }> = {
  expired: { background: 'var(--bad-bg)', color: 'var(--bad)' },
  expiring: { background: 'var(--warn-bg)', color: 'var(--warn)' },
  valid: {},
  recorded: {},
  missing: { color: 'var(--muted)' },
};

function formatDate(date: string, lang: Lang): string {
  const [y, m, d] = date.split('-').map(Number);
  if (!y || !m || !d) return date;
  return new Date(y, m - 1, d).toLocaleDateString(locale(lang), { day: 'numeric', month: 'short', year: 'numeric' });
}

type DocDraft = { number: string; issueDate: string; expiryDate: string };
type StaffDraft = { name: string; licenceNumber: string; licenceExpiry: string; policeVerificationDate: string; medicalDate: string };
type Draft = { documents: Record<DocumentKind, DocDraft>; driver: StaffDraft; attendant: StaffDraft };
const STAFF_FIELDS: [keyof StaffDraft, AdminKey, 'text' | 'date'][] = [
  ['name', 'compliance.staff.name', 'text'], ['licenceNumber', 'compliance.staff.licenceNumber', 'text'],
  ['licenceExpiry', 'compliance.staff.licenceExpiry', 'date'], ['policeVerificationDate', 'compliance.staff.police', 'date'],
  ['medicalDate', 'compliance.staff.medical', 'date'],
];

const staffDraft = (s: StaffRecord | null): StaffDraft => ({
  name: s?.name ?? '', licenceNumber: s?.licenceNumber ?? '', licenceExpiry: s?.licenceExpiry ?? '',
  policeVerificationDate: s?.policeVerificationDate ?? '', medicalDate: s?.medicalDate ?? '',
});
export function draftOf(v: VehicleProfile): Draft {
  const documents = Object.fromEntries(DOCUMENT_KINDS.map(kind => {
    const d = v.documents.find(doc => doc.kind === kind);
    return [kind, { number: d?.number ?? '', issueDate: d?.issueDate ?? '', expiryDate: d?.expiryDate ?? '' }];
  })) as Record<DocumentKind, DocDraft>;
  return { documents, driver: staffDraft(v.driver), attendant: staffDraft(v.attendant) };
}

const vahanDates = (r: VahanRecord): [DocumentKind, string | null][] =>
  [['fitness', r.fitnessExpiry], ['permit', r.permitExpiry], ['insurance', r.insuranceExpiry], ['puc', r.pucExpiry]];

const orNull = (s: string) => s.trim() || null;
function staffOf(s: StaffDraft): StaffRecord | null | 'nameNeeded' {
  const values = Object.values(s).map(x => x.trim());
  if (values.every(x => !x)) return null;
  if (!s.name.trim()) return 'nameNeeded';
  return { name: s.name.trim(), licenceNumber: orNull(s.licenceNumber), licenceExpiry: orNull(s.licenceExpiry),
    policeVerificationDate: orNull(s.policeVerificationDate), medicalDate: orNull(s.medicalDate) };
}
export function profileOf(d: Draft): ComplianceProfile | { nameNeeded: 'driver' | 'attendant' } {
  const driver = staffOf(d.driver), attendant = staffOf(d.attendant);
  if (driver === 'nameNeeded') return { nameNeeded: 'driver' };
  if (attendant === 'nameNeeded') return { nameNeeded: 'attendant' };
  const documents = DOCUMENT_KINDS.map(kind => ({ kind, number: orNull(d.documents[kind].number),
    issueDate: orNull(d.documents[kind].issueDate), expiryDate: orNull(d.documents[kind].expiryDate) }))
    .filter(doc => doc.number || doc.issueDate || doc.expiryDate);
  return { documents, driver, attendant };
}

export function CompliancePanel({ identity }: { identity: Identity }) {
  const { t, lang } = useLang();
  const [vehicles, setVehicles] = useState<VehicleProfile[] | null>(null);
  const [limit, setLimit] = useState('');
  const [error, setError] = useState<Msg | null>(null);
  const [message, setMessage] = useState<Msg | null>(null);
  const [editing, setEditing] = useState<{ vehicle: VehicleProfile; draft: Draft } | null>(null);
  const [busy, setBusy] = useState(false);
  const [vahan, setVahan] = useState(false);
  const [found, setFound] = useState<VahanRecord | null | undefined>(undefined);
  const today = indiaToday();

  const load = useCallback(async () => {
    try {
      const result = await listCompliance(identity);
      setVehicles(result.vehicles);
      setLimit(String(result.speedLimitKmh));
      setVahan(result.vahan === true);
      setError(null);
    } catch {
      setError(msg('compliance.loadFailed'));
    }
  }, [identity]);
  useEffect(() => { void load(); }, [load]);

  const statusText = (status: ExpiryStatus, date: string | null | undefined) =>
    t(`compliance.status.${status}`, { date: date ? formatDate(date, lang) : '' });

  async function save(event: FormEvent) {
    event.preventDefault();
    if (!editing) return;
    const profile = profileOf(editing.draft);
    if ('nameNeeded' in profile) {
      setError(msg('compliance.nameNeeded', { who: t(profile.nameNeeded === 'driver' ? 'compliance.driver' : 'compliance.attendant').toLowerCase() }));
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const saved = await saveCompliance(identity, editing.vehicle.vehicleId, profile);
      setVehicles(list => list?.map(v => (v.vehicleId === saved.vehicleId ? saved : v)) ?? null);
      setMessage(msg('compliance.saved', { bus: saved.registration }));
      setEditing(null);
    } catch (e) {
      setError(errorMsg(e));
    } finally {
      setBusy(false);
    }
  }

  async function checkVahan() {
    if (!editing) return;
    setBusy(true);
    setError(null);
    try {
      setFound(await vahanLookup(identity, editing.vehicle.vehicleId));
    } catch (e) {
      setFound(undefined);
      setError(errorMsg(e));
    } finally {
      setBusy(false);
    }
  }

  function applyVahanDates(r: VahanRecord) {
    if (!editing) return;
    const documents = { ...editing.draft.documents };
    for (const [kind, date] of vahanDates(r)) if (date) documents[kind] = { ...documents[kind], expiryDate: date };
    setEditing({ ...editing, draft: { ...editing.draft, documents } });
    setFound(undefined);
  }

  async function saveLimit(event: FormEvent) {
    event.preventDefault();
    const n = Number(limit);
    if (!Number.isInteger(n) || n < 1 || n > 200) { setError(msg('compliance.speedInvalid')); return; }
    setError(null);
    try {
      await setSpeedLimit(identity, n);
      setMessage(msg('compliance.speedSaved', { n }));
    } catch (e) {
      setError(errorMsg(e));
    }
  }

  const setDoc = (kind: DocumentKind, field: keyof DocDraft, value: string) => editing && setEditing({
    ...editing, draft: { ...editing.draft, documents: { ...editing.draft.documents, [kind]: { ...editing.draft.documents[kind], [field]: value } } } });
  const setStaff = (who: 'driver' | 'attendant', field: keyof StaffDraft, value: string) => editing && setEditing({
    ...editing, draft: { ...editing.draft, [who]: { ...editing.draft[who], [field]: value } } });

  const cell = { border: '1px solid var(--line)', padding: 4, verticalAlign: 'top' as const };
  const staffCell = (s: StaffRecord | null) => {
    if (!s) return <td style={{ ...cell, ...TONE.missing }}>{t('compliance.staff.none')}</td>;
    const st = expiryStatus(s.licenceExpiry, today, !!(s.licenceNumber || s.licenceExpiry));
    return (
      <td style={cell}>{s.name}
        {(s.licenceNumber || s.licenceExpiry) && <div style={TONE[st]}>{t('compliance.staff.licence', { status: statusText(st, s.licenceExpiry) })}</div>}
      </td>
    );
  };

  return (
    <section aria-label={t('compliance.region')} style={{ marginTop: 32 }}>
      <h2>{t('compliance.title')}</h2>
      <p style={{ color: 'var(--muted)', margin: '4px 0' }}>{t('compliance.intro')}</p>
      <p role="alert" style={{ color: 'var(--bad)', minHeight: '1.25em', margin: '8px 0' }}>{show(t, error)}</p>
      <p role="status" style={{ color: 'var(--ok)', minHeight: '1.25em', margin: '8px 0' }}>{show(t, message)}</p>
      {vehicles === null ? (error ? null : <p>{t('status.loading')}</p>) : vehicles.length === 0 ? <p>{t('compliance.empty')}</p> : (
        <>
          <p>
            <button type="button" onClick={() => downloadCsv(`traqbus-compliance-${today}.csv`, profileRows(vehicles, today))}>{t('compliance.export')}</button>
          </p>
          <div style={{ overflowX: 'auto' }}>
            <table style={{ borderCollapse: 'collapse', fontSize: 13 }}>
              <thead>
                <tr>
                  <th style={cell}>{t('compliance.col.bus')}</th>
                  {DOCUMENT_KINDS.map(kind => <th key={kind} style={cell}>{t(`compliance.doc.${kind}`)}</th>)}
                  <th style={cell}>{t('compliance.col.driver')}</th>
                  <th style={cell}>{t('compliance.col.attendant')}</th>
                  <th style={cell} />
                </tr>
              </thead>
              <tbody>
                {vehicles.map(v => (
                  <tr key={v.vehicleId}>
                    <th scope="row" style={cell}>{v.registration}</th>
                    {DOCUMENT_KINDS.map(kind => {
                      const doc = v.documents.find(d => d.kind === kind);
                      const st = expiryStatus(doc?.expiryDate, today, !!doc);
                      return (
                        <td key={kind} style={{ ...cell, ...TONE[st] }} data-status={st}>
                          {statusText(st, doc?.expiryDate)}{doc?.number ? <div style={{ color: 'var(--muted)' }}>{doc.number}</div> : null}
                        </td>
                      );
                    })}
                    {staffCell(v.driver)}
                    {staffCell(v.attendant)}
                    <td style={cell}>
                      <button type="button" aria-label={`${t('compliance.edit')} ${v.registration}`}
                        onClick={() => { setMessage(null); setFound(undefined); setEditing({ vehicle: v, draft: draftOf(v) }); }}>{t('compliance.edit')}</button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}

      {editing && (
        <form onSubmit={e => void save(e)} style={{ border: '1px solid var(--line)', borderRadius: 10, padding: 12, marginTop: 12 }}>
          <h3 style={{ marginTop: 0 }}>{t('compliance.editTitle', { bus: editing.vehicle.registration })}</h3>
          <table style={{ borderCollapse: 'collapse', fontSize: 13 }}>
            <thead>
              <tr><th />
                <th style={cell}>{t('compliance.field.number')}</th>
                <th style={cell}>{t('compliance.field.issueDate')}</th>
                <th style={cell}>{t('compliance.field.expiryDate')}</th>
              </tr>
            </thead>
            <tbody>
              {DOCUMENT_KINDS.map(kind => {
                const d = editing.draft.documents[kind];
                const label = t(`compliance.doc.${kind}`);
                return (
                  <tr key={kind}>
                    <th scope="row" style={{ ...cell, textAlign: 'left' }}>{label}</th>
                    <td style={cell}><input aria-label={`${label}: ${t('compliance.field.number')}`} value={d.number} maxLength={160} onChange={e => setDoc(kind, 'number', e.target.value)} /></td>
                    <td style={cell}><input type="date" aria-label={`${label}: ${t('compliance.field.issueDate')}`} value={d.issueDate} onChange={e => setDoc(kind, 'issueDate', e.target.value)} /></td>
                    <td style={cell}><input type="date" aria-label={`${label}: ${t('compliance.field.expiryDate')}`} value={d.expiryDate} onChange={e => setDoc(kind, 'expiryDate', e.target.value)} /></td>
                  </tr>
                );
              })}
            </tbody>
          </table>
          {(['driver', 'attendant'] as const).map(who => (
            <fieldset key={who} style={{ marginTop: 12 }}>
              <legend>{t(`compliance.${who}`)}</legend>
              {STAFF_FIELDS.map(([field, key, type]) => (
                <label key={field} style={{ display: 'inline-block', marginRight: 12 }}>{t(key)}{' '}
                  <input type={type} aria-label={`${t(`compliance.${who}`)}: ${t(key)}`} value={editing.draft[who][field]}
                    maxLength={type === 'text' ? 160 : undefined} onChange={e => setStaff(who, field, e.target.value)} />
                </label>
              ))}
            </fieldset>
          ))}
          {found === null && <p role="status">{t('vahan.notFound')}</p>}
          {found && (
            <div role="status" style={{ border: '1px solid var(--crease)', borderRadius: 8, padding: 8, marginTop: 12 }}>
              <p style={{ margin: 0 }}>{t('vahan.found', { bus: found.registration })}</p>
              <ul style={{ margin: '4px 0' }}>{vahanDates(found).map(([kind, date]) => (
                <li key={kind}>{t(`compliance.doc.${kind}`)}: {date ? formatDate(date, lang) : t('compliance.status.missing')}</li>
              ))}</ul>
              <button type="button" onClick={() => applyVahanDates(found)}>{t('vahan.use')}</button>
            </div>
          )}
          <p>
            <button type="submit" disabled={busy}>{t('action.save')}</button>{' '}
            {vahan && <><button type="button" disabled={busy} onClick={() => void checkVahan()}>{t('vahan.check')}</button>{' '}</>}
            <button type="button" onClick={() => { setEditing(null); setError(null); }}>{t('action.cancel')}</button>
          </p>
        </form>
      )}

      {vehicles !== null && (
        <form onSubmit={e => void saveLimit(e)} style={{ marginTop: 12 }}>
          <label>{t('compliance.speedLimit')}{' '}
            <input type="number" min={1} max={200} step={1} value={limit} onChange={e => setLimit(e.target.value)} style={{ width: 80 }} />
          </label>{' '}
          <button type="submit">{t('compliance.speedSave')}</button>
        </form>
      )}
      {vehicles !== null && vehicles.length > 0 && <ReportSection identity={identity} />}
      {vehicles !== null && <AuditSection identity={identity} />}
    </section>
  );
}

// Print shows only the report, on A4, with table headers repeated on each page.
const PRINT_CSS = `
@media print {
  @page { size: A4 portrait; margin: 12mm; }
  body * { visibility: hidden; }
  .traqbus-print, .traqbus-print * { visibility: visible; }
  .traqbus-print { position: absolute; left: 0; top: 0; width: 100%; font: 10pt/1.3 system-ui, sans-serif; color: #000; }
  .traqbus-print .no-print { display: none !important; }
  .traqbus-print table { width: 100%; border-collapse: collapse; }
  .traqbus-print th, .traqbus-print td { border: 1px solid #000 !important; padding: 3px 4px; background: none !important; color: #000 !important; }
  .traqbus-print thead { display: table-header-group; }
  .traqbus-print tr { break-inside: avoid; }
}`;

export function documentSummary(v: ReportVehicle, t: ReturnType<typeof useLang>['t']): string {
  const names = (status: ExpiryStatus) => DOCUMENT_KINDS.filter(k => v.documents[k] === status).map(k => t(`compliance.doc.${k}`)).join(', ');
  const parts = (['expired', 'expiring', 'missing'] as const).filter(s => names(s)).map(s => t(`report.docs.${s}`, { list: names(s) }));
  return parts.length ? parts.join('. ') : t('report.docs.ok');
}

function ReportSection({ identity }: { identity: Identity }) {
  const { t, lang } = useLang();
  const [month, setMonth] = useState(() => previousMonth(indiaToday()));
  const [report, setReport] = useState<MonthlyReport | null>(null);
  const [error, setError] = useState<Msg | null>(null);
  const [busy, setBusy] = useState(false);

  async function show_(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError(null);
    try {
      setReport(await complianceReport(identity, month));
    } catch (e) {
      setReport(null);
      setError(errorMsg(e));
    } finally {
      setBusy(false);
    }
  }

  const monthName = (m: string) => {
    const [y, mo] = m.split('-').map(Number);
    return new Date(y, mo - 1, 1).toLocaleDateString(locale(lang), { month: 'long', year: 'numeric' });
  };
  const cell = { border: '1px solid var(--line)', padding: 4, verticalAlign: 'top' as const };
  const panicText = (p: ReportVehicle['panic']) => {
    const total = p.open + p.genuine + p.accidental + p.test;
    return total ? t('report.panic.summary', { total, ...p }) : t('report.panic.none');
  };

  return (
    <div style={{ marginTop: 24 }}>
      <style>{PRINT_CSS}</style>
      <h3>{t('report.title')}</h3>
      <p style={{ color: 'var(--muted)', margin: '4px 0' }}>{t('report.intro')}</p>
      <form onSubmit={e => void show_(e)}>
        <label>{t('report.month')}{' '}
          <input type="month" value={month} required onChange={e => setMonth(e.target.value)} />
        </label>{' '}
        <button type="submit" disabled={busy || !month}>{t('report.show')}</button>
      </form>
      <p role="alert" style={{ color: 'var(--bad)', minHeight: '1.25em', margin: '8px 0' }}>{error ? `${t('report.loadFailed')} ${show(t, error)}` : ''}</p>
      {report && (
        <div className="traqbus-print">
          <p className="no-print">
            <button type="button" onClick={() => downloadCsv(`traqbus-report-${report.month}.csv`, reportRows(report))}>{t('report.export')}</button>{' '}
            <button type="button" onClick={() => globalThis.print?.()}>{t('report.print')}</button>
          </p>
          <h4 style={{ margin: '8px 0 4px' }}>{t('report.heading', { month: monthName(report.month) })}</h4>
          <p style={{ margin: '0 0 8px' }}>{t('report.meta', { school: report.schoolId, limit: report.speedLimitKmh,
            date: formatDate(report.monthEnd, lang), generated: new Date(report.generatedAt).toLocaleString(locale(lang)) })}</p>
          {report.auditHead && <p style={{ margin: '0 0 8px', wordBreak: 'break-all' }}>{t('report.auditHead', { seq: report.auditHead.seq, hash: report.auditHead.hash })}</p>}
          {report.tripsWithoutBus > 0 && <p>{t('report.withoutBus', { n: report.tripsWithoutBus })}</p>}
          {report.vehicles.length === 0 ? <p>{t('report.empty')}</p> : (
            <table style={{ borderCollapse: 'collapse', fontSize: 13 }}>
              <thead>
                <tr>
                  <th style={cell}>{t('compliance.col.bus')}</th>
                  <th style={cell}>{t('report.col.trips')}</th>
                  <th style={cell}>{t('report.col.distance')}</th>
                  <th style={cell}>{t('report.col.overSpeed')}</th>
                  <th style={cell}>{t('report.col.panic')}</th>
                  <th style={cell}>{t('report.col.documents')}</th>
                  <th style={cell}>{t('report.col.licence')}</th>
                  <th style={cell}>{t('report.col.staff')}</th>
                </tr>
              </thead>
              <tbody>
                {report.vehicles.map(v => {
                  const docs = documentSummary(v, t);
                  const worst: ExpiryStatus = DOCUMENT_KINDS.some(k => v.documents[k] === 'expired') ? 'expired'
                    : DOCUMENT_KINDS.some(k => v.documents[k] === 'expiring') ? 'expiring' : 'valid';
                  return (
                    <tr key={v.vehicleId}>
                      <th scope="row" style={cell}>{v.registration}</th>
                      <td style={cell}>{v.tripsRun}</td>
                      <td style={cell}>{v.distanceKm ?? '-'}</td>
                      <td style={cell}>{v.overSpeedEvents === null ? t('report.noSpeed') : t('report.maxSpeed', { n: v.overSpeedEvents, max: v.maxSpeedKmh ?? 0 })}</td>
                      <td style={cell}>{panicText(v.panic)}</td>
                      <td style={{ ...cell, ...TONE[worst] }}>{docs}</td>
                      <td style={{ ...cell, ...TONE[v.driverLicence] }}>{v.driverLicence === 'valid' ? t('report.licence.future') : t(`compliance.status.${v.driverLicence}`, { date: '' }).trim()}</td>
                      <td style={cell}>{[v.driver, v.attendant].filter(Boolean).join(', ') || t('compliance.staff.none')}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          )}
          <p style={{ color: 'var(--muted)', fontSize: 12 }}>{t('report.notes')}</p>
        </div>
      )}
    </div>
  );
}

// The trip audit log check (#100). The fingerprint is the chain head's hash, shortened on screen.
function AuditSection({ identity }: { identity: Identity }) {
  const { t } = useLang();
  const [result, setResult] = useState<ChainReport | null>(null);
  const [error, setError] = useState<Msg | null>(null);
  const [busy, setBusy] = useState(false);
  async function check() {
    setBusy(true);
    setError(null);
    try {
      setResult(await verifyAuditLog(identity));
    } catch (e) {
      setResult(null);
      setError(errorMsg(e));
    } finally {
      setBusy(false);
    }
  }
  return (
    <div style={{ marginTop: 24 }}>
      <h3>{t('audit.title')}</h3>
      <p style={{ color: 'var(--muted)', margin: '4px 0' }}>{t('audit.intro')}</p>
      <button type="button" disabled={busy} onClick={() => void check()}>{t('audit.check')}</button>
      {error && <p role="alert" style={{ color: 'var(--bad)' }}>{t('audit.failed')} {show(t, error)}</p>}
      {result && (result.ok
        ? <p role="status" style={{ color: 'var(--ok)' }}>{result.head
            ? t('audit.ok', { n: result.checked, seq: result.head.seq, hash: result.head.hash })
            : t('audit.empty')}</p>
        : <p role="alert" style={{ ...TONE.expired, padding: 8 }}>
            {t('audit.broken', { seq: result.firstBroken!.seq, n: result.checked })} ({result.firstBroken!.reason})
          </p>)}
    </div>
  );
}
