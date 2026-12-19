// The crew's day around a trip (ADR 0018): check in, the stops, who to call, SOS and bus problems.
import { useEffect, useState } from 'react';
import { ApiError, ISSUE_CATEGORIES, VEHICLE_CHECKS, type Duty, type IssueCategory, type VehicleCheck } from '../../../packages/api-client/src/index.ts';
import { locale } from '../../../packages/i18n/src/index.ts';
import { directionsTo, watchSos } from '../../../packages/api-client/src/operations.ts';
import { FILE_ACCEPT, readyFile } from '../../../packages/ui/file.ts';
import { as, ops, type Identity } from './api.ts';
import { useLang } from './lang.tsx';

const REFRESH_MS = 5 * 60_000;
type DutyState = { duty: Duty | null; failed: boolean; setDuty: (d: Duty) => void };
export function useDuty(identity: Identity): DutyState {
  const [duty, setDuty] = useState<Duty | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    let live = true;
    setDuty(null);
    const load = () => ops.getDuty(as(identity)).then(d => { if (live) { setDuty(d); setFailed(false); } }, () => { if (live) setFailed(true); });
    void load();
    const timer = setInterval(load, REFRESH_MS);
    return () => { live = false; clearInterval(timer); };
  }, [identity.school, identity.user]); // eslint-disable-line react-hooks/exhaustive-deps
  return { duty, failed, setDuty };
}

export function DutyCard({ identity, state: { duty, failed, setDuty }, tripId, bus }: { identity: Identity; state: DutyState; tripId: string; bus?: string | null }) {
  const { t, lang } = useLang();
  const [checkFailed, setCheckFailed] = useState(false);
  const [faults, setFaults] = useState<VehicleCheck[]>([]);
  const today = duty?.trips.find(x => x.tripId === tripId);
  const stops = today?.stops ?? [];
  const checkIn = () => { setCheckFailed(false); ops.checkIn(as(identity), faults).then(r => duty && setDuty({ ...duty, ...r }), () => setCheckFailed(true)); };
  if (!duty) return failed ? <p className="muted">{t('duty.failed')}</p> : null;
  return (
    <section>
      {duty.checkedInAt ? <p role="status">{t('duty.checkedIn', { time: new Date(duty.checkedInAt).toLocaleTimeString(locale(lang), { hour: 'numeric', minute: '2-digit' }) })}</p>
        : <><fieldset><legend>{t('duty.check')}</legend>{VEHICLE_CHECKS.map(c => <label key={c} style={{ display: 'block', padding: '6px 0' }}><input type="checkbox" checked={faults.includes(c)} onChange={e => setFaults(f => e.target.checked ? [...f, c] : f.filter(x => x !== c))} /> {t(`duty.check.${c}`)}</label>)}</fieldset>
          <button type="button" onClick={checkIn}>{t('duty.checkIn')}</button></>}
      {duty.checkedInAt && !!duty.faults?.length && <p>{t('duty.faults', { list: duty.faults.map(c => t(`duty.check.${c}`)).join(', ') })}</p>}
      {checkFailed && <p role="alert">{t('error.offline')}</p>}
      {bus && <p><strong>{t('duty.bus', { bus })}</strong></p>}
      {today?.notes?.map((n, i) => <p key={i} role="status" style={{ whiteSpace: 'pre-wrap' }}><strong>{n}</strong></p>)}
      {!!today?.notRiding?.length && <p role="status"><strong>{t('duty.notRiding', { list: today.notRiding.join(', ') })}</strong></p>}
      {stops.length > 0 && <><h3>{t('duty.stops')}</h3><ol>{stops.map(s => <li key={s.id}>{s.name}{s.time && <>, {s.time}</>}{s.skipped ? <strong> ({t('duty.skipped')})</strong> : <> <a href={directionsTo(s)} target="_blank" rel="noreferrer" aria-label={`${t('duty.directions')}: ${s.name}`}>{t('duty.directions')}</a></>}</li>)}</ol></>}
      <Contacts duty={duty} />
    </section>
  );
}

function Contacts({ duty }: { duty: Duty }) {
  const { t } = useLang();
  const { phone, emergencyPhone } = duty.school;
  if (!phone && !emergencyPhone) return null;
  return <><h3>{t('contact.title')}</h3>
    {phone && <p><a href={`tel:${phone}`}>{t('contact.office', { phone })}</a></p>}
    {emergencyPhone && <p><a href={`tel:${emergencyPhone}`}>{t('contact.emergency', { phone: emergencyPhone })}</a></p>}</>;
}

export function Sos({ identity, tripId, at }: { identity: Identity; tripId: string; at: () => { latitude: number; longitude: number } | null }) {
  const { t } = useLang();
  const [state, setState] = useState<'idle' | 'sending' | 'sent' | 'failed'>('idle');
  const send = () => {
    if (state === 'sending' || !window.confirm(`${t('sos.title')}\n\n${t('sos.confirm')}`)) return;
    setState('sending');
    const point = at();
    watchSos(ops.raiseSos(as(identity), tripId, point && { latitude: point.latitude, longitude: point.longitude }), setState);
  };
  return (
    <div style={{ margin: '12px 0' }}>
      <button type="button" className="danger big" onClick={send} disabled={state === 'sending'}>{t(state === 'sending' ? 'sos.sending' : 'sos.button')}</button>
      {state !== 'idle' && <p role="alert">{state !== 'sending' && t(`sos.${state}`)} <a href="tel:112">112</a></p>}
    </div>
  );
}

export function IssueReport({ identity, tripId }: { identity: Identity; tripId: string }) {
  const { t } = useLang();
  const [open, setOpen] = useState(false);
  const [id, setId] = useState(() => crypto.randomUUID()); // kept through a failed send, so a retry is the same report
  const [category, setCategory] = useState<IssueCategory>('breakdown');
  const [note, setNote] = useState('');
  const [photo, setPhoto] = useState<File | null>(null);
  const [state, setState] = useState<'idle' | 'sending' | 'sent' | 'photoFailed' | 'failed' | 'changed'>('idle');
  async function send() {
    if (state === 'sending') return;
    setState('sending');
    try { await ops.reportIssue(as(identity), { id, tripId, category, ...(note.trim() ? { note: note.trim() } : {}) }); }
    catch (e) { if (e instanceof ApiError && e.status === 409) { setId(crypto.randomUUID()); setState('changed'); } else setState('failed'); return; }
    let photoSent = true;
    if (photo) {
      try {
        const ready = await readyFile(photo);
        if (ready) await ops.uploadFile(as(identity), { ownerKind: 'issue', ownerId: id, ...ready }); else photoSent = false;
      } catch { photoSent = false; }
    }
    setState(photoSent ? 'sent' : 'photoFailed');
    setOpen(false); setNote(''); setPhoto(null); setId(crypto.randomUUID());
  }
  return (
    <div style={{ marginTop: 12 }}>
      {!open && <button type="button" onClick={() => { setOpen(true); setState('idle'); }}>{t('issue.report')}</button>}
      {open && (
        <form onSubmit={e => { e.preventDefault(); void send(); }}>
          <label>{t('issue.what')} <select value={category} onChange={e => setCategory(e.target.value as IssueCategory)}>{ISSUE_CATEGORIES.map(c => <option key={c} value={c}>{t(`issue.${c}`)}</option>)}</select></label>
          <label>{t('issue.note')} <input value={note} maxLength={500} onChange={e => setNote(e.target.value)} /></label>
          <label>{t('issue.photo')} <input type="file" accept={FILE_ACCEPT.replace('application/pdf,', '')} onChange={e => setPhoto(e.target.files?.[0] ?? null)} /></label>
          <button type="submit" disabled={state === 'sending'}>{t(state === 'sending' ? 'issue.sending' : 'issue.send')}</button>
          <button type="button" onClick={() => setOpen(false)}>{t('issue.close')}</button>
        </form>
      )}
      {(state === 'sent' || state === 'photoFailed') && <p role="status">{t(`issue.${state}`)}</p>}
      {(state === 'failed' || state === 'changed') && <p role="alert">{t(state === 'failed' ? 'error.offline' : 'error.sentBefore')}</p>}
    </div>
  );
}
