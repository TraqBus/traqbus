// Planning around the timetable (ADR 0019): temporary route changes, holidays, bus maintenance, and
// the office's own accounts, campuses and notification choices.
import { useCallback, useEffect, useRef, useState, type DependencyList } from 'react';
import { ApiError, OPTIONAL_PUSHES } from '../../../packages/api-client/src/index.ts';
import { schoolToday } from '../../../packages/api-client/src/service-date.ts';
import { adminT } from '../../../packages/i18n/src/admin.ts';
import { locale } from '../../../packages/i18n/src/index.ts';
import { ops, type Holiday, type Identity, type Office, type OptionalPush, type Route, type School, type Service } from './api.ts';
import { useLang } from './lang.tsx';
import { errorMsg, msg, show, type Msg } from './messages.ts';

export const useDay = () => { const { lang } = useLang(); return (day: string) => new Date(day + 'T00:00:00').toLocaleDateString(locale(lang), { day: 'numeric', month: 'short', year: 'numeric' }); };

// A list that loads by itself, and changes that report what happened and load it again.
function useList<T>(read: () => Promise<T>, deps: DependencyList) {
  const [data, setData] = useState<T | null>(null);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<Msg | null>(null);
  const [error, setError] = useState<Msg | null>(null);
  const load = useCallback(() => read().then(setData, e => setError(errorMsg(e))), deps); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { void load(); }, [load]);
  async function run(work: () => Promise<Msg | void>) {
    if (busy) return;
    setBusy(true); setNote(null); setError(null);
    try { setNote(await work() ?? null); await load(); } catch (e) { setError(errorMsg(e)); } finally { setBusy(false); }
  }
  return { data, busy, note, error, run, load };
}

export function RouteChangesPanel({ identity, routes }: { identity: Identity; routes: Route[] }) {
  const { t } = useLang();
  const date = useDay();
  const { data, busy, note, error, run, load } = useList(() => ops.listRouteChanges(identity), [identity]);
  const blank = () => ({ routeId: '', stopId: '', useStopId: '', from: schoolToday(), to: schoolToday(), note: '' });
  const [draft, setDraft] = useState(blank);
  const id = useRef<string | null>(null); // kept through a failed save, so a retry is the same change
  const edit = (patch: Partial<typeof draft>) => setDraft(d => ({ ...d, ...patch }));
  const stops = routes.find(r => r.id === draft.routeId)?.stops ?? [];
  const save = () => run(async () => {
    const { stopId, useStopId, ...rest } = draft;
    id.current ??= crypto.randomUUID();
    const { recipients } = await ops.addRouteChange(identity, { id: id.current, ...rest, note: draft.note.trim(), ...(stopId ? { stopId } : {}), ...(stopId && useStopId ? { useStopId } : {}) })
      .catch(e => {
        if (!(e instanceof ApiError && e.status === 409)) throw e;
        id.current = null; // an earlier version of this change was saved and parents were told
        void load();
        return { recipients: -1 };
      });
    id.current = null;
    if (recipients < 0) return msg('change.savedBefore');
    setDraft(blank());
    return msg('change.saved', { n: recipients });
  });
  return (
    <section aria-label={t('change.title')}>
      <h2>{t('change.title')}</h2>
      <p className="muted">{t('change.intro')}</p>
      {data && data.length > 0 && <ul className="rows">{data.map(c => (
        <li key={c.id}><span className="row-main"><strong>{c.routeName}</strong> {t('change.line', { from: date(c.from), to: date(c.to) })}{' '}
          {c.stopName && <span>{t('change.skip', { stop: c.stopName })}{c.useStopName && <>, {t('change.instead', { stop: c.useStopName })}</>}</span>}<br /><small className="long">{c.note}</small></span>
          <button type="button" disabled={busy} aria-label={t('change.endLabel', { route: c.routeName })} onClick={() => {
            // Parents read in their own language, and this text is ours, so it goes out in both.
            const text = `${adminT('en')('change.endMessage', { route: c.routeName })}\n${adminT('hi')('change.endMessage', { route: c.routeName })}`;
            if (window.confirm(t('change.endConfirm', { route: c.routeName }))) void run(async () => { await ops.cancelRouteChange(identity, c.id, crypto.randomUUID(), text.slice(0, 500)); });
          }}>{t('change.end')}</button></li>
      ))}</ul>}
      <details open={draft.routeId !== ''}>
        <summary>{t('change.add')}</summary>
        <form onSubmit={e => { e.preventDefault(); void save(); }}>
          <label>{t('change.route')} <select value={draft.routeId} required onChange={e => edit({ routeId: e.target.value, stopId: '', useStopId: '' })}><option value="">{t('panic.choose')}</option>{routes.map(r => <option key={r.id} value={r.id}>{r.name}</option>)}</select></label>
          <label>{t('change.stop')} <select value={draft.stopId} onChange={e => edit({ stopId: e.target.value, useStopId: '' })}><option value="">{t('change.noStop')}</option>{stops.map(s => <option key={s.id} value={s.id}>{s.name}</option>)}</select></label>
          {draft.stopId && <label>{t('change.use')} <select value={draft.useStopId} onChange={e => edit({ useStopId: e.target.value })}><option value="">{t('change.noUse')}</option>{stops.filter(s => s.id !== draft.stopId).map(s => <option key={s.id} value={s.id}>{s.name}</option>)}</select></label>}
          <label>{t('change.from')} <input type="date" required value={draft.from} onChange={e => edit({ from: e.target.value, ...(e.target.value > draft.to ? { to: e.target.value } : {}) })} /></label>
          <label>{t('change.to')} <input type="date" required min={draft.from} value={draft.to} onChange={e => edit({ to: e.target.value })} /></label>
          <label className="full">{t('change.note')} <textarea required rows={2} maxLength={500} value={draft.note} onChange={e => edit({ note: e.target.value })} /></label>
          <button type="submit" disabled={busy || !draft.note.trim()}>{t(busy ? 'status.saving' : 'change.save')}</button>
        </form>
      </details>
      <p role="status" className="done-note">{show(t, note)}</p>
      {error && <p role="alert">{show(t, error)}</p>}
    </section>
  );
}

export function HolidaysPanel({ identity, onHolidays }: { identity: Identity; onHolidays: (h: Holiday[]) => void }) {
  const { t } = useLang();
  const date = useDay();
  const { data, busy, error, run } = useList(() => ops.listHolidays(identity), [identity]);
  useEffect(() => { if (data) onHolidays(data); }, [data]); // eslint-disable-line react-hooks/exhaustive-deps
  const [day, setDay] = useState('');
  const [name, setName] = useState('');
  return (
    <section aria-label={t('holiday.title')}>
      <h2>{t('holiday.title')}</h2>
      <p className="muted">{t('holiday.hint')}</p>
      {data?.length === 0 && <p className="empty">{t('holiday.none')}</p>}
      {data && data.length > 0 && <ul className="rows">{data.map(h => (
        <li key={h.day}><span className="row-main"><strong>{h.name}</strong> {date(h.day)}</span>
          <button type="button" disabled={busy} aria-label={t('holiday.remove', { name: h.name })} onClick={() => void run(async () => { await ops.deleteHoliday(identity, h.day); })}>{t('action.delete')}</button></li>
      ))}</ul>}
      <form onSubmit={e => { e.preventDefault(); void run(async () => { await ops.saveHoliday(identity, { day, name: name.trim() }); setDay(''); setName(''); }); }}>
        <label>{t('holiday.day')} <input type="date" required min={schoolToday()} value={day} onChange={e => setDay(e.target.value)} /></label>
        <label>{t('holiday.name')} <input required maxLength={80} value={name} onChange={e => setName(e.target.value)} /></label>
        <button type="submit" disabled={busy || !name.trim()}>{t('holiday.add')}</button>
      </form>
      {error && <p role="alert">{show(t, error)}</p>}
    </section>
  );
}

// Each tick saves at once.
export function PushSettings({ identity, school, onSaved }: { identity: Identity; school: School; onSaved: (s: School) => void }) {
  const { t } = useLang();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<Msg | null>(null);
  const off = school.pushOff ?? [];
  async function toggle(kind: OptionalPush, on: boolean) {
    setBusy(true); setError(null);
    try {
      const latest = await ops.getSchool(identity);
      onSaved(await ops.saveSchool(identity, { pushOff: [...(latest.pushOff ?? []).filter(k => k !== kind), ...(on ? [] : [kind])] }));
    } catch (e) { setError(errorMsg(e)); } finally { setBusy(false); }
  }
  return (
    <section aria-label={t('push.title')}>
      <h2>{t('push.title')}</h2>
      <p className="muted">{t('push.intro')}</p>
      {OPTIONAL_PUSHES.map(k => <p key={k}><label><input type="checkbox" checked={!off.includes(k)} disabled={busy} onChange={e => void toggle(k, e.target.checked)} /> {t(`push.${k}`)}</label></p>)}
      {error && <p role="alert">{show(t, error)}</p>}
    </section>
  );
}

export function OfficePanel({ identity, office }: { identity: Identity; office: Office | null }) {
  const { t } = useLang();
  const { data: campuses } = useList(() => ops.listCampuses(identity), [identity]);
  return <>
    {campuses && campuses.length > 1 && (
      <section aria-label={t('campus.title')}>
        <h2>{t('campus.title')}</h2>
        <p className="muted">{t('campus.hint')}</p>
        <div className="scroll" tabIndex={0} role="region" aria-label={t('campus.title')}><table>
          <thead><tr><th>{t('campus.name')}</th><th>{t('campus.running')}</th><th>{t('campus.toStart')}</th><th>{t('campus.finished')}</th><th>{t('campus.complaints')}</th><th>{t('campus.alarms')}</th></tr></thead>
          <tbody>{campuses.map(c => <tr key={c.schoolId}><td><strong>{c.name}</strong></td><td>{c.running}</td><td>{c.toStart}</td><td>{c.finished}</td><td>{c.openComplaints}</td>
            <td>{c.openAlarms > 0 ? <span className="badge delayed">{c.openAlarms}</span> : 0}</td></tr>)}</tbody>
        </table></div>
      </section>
    )}
    {office && (
      <section aria-label={t('office.title')}>
        <h2>{t('office.title')}</h2>
        <p className="muted">{t('office.intro')}</p>
        {office.plan && <p>{t(`office.plan.${office.plan}`)}{office.seats !== null && <>. {t('office.seats', { used: office.people.length, n: office.seats })}</>}</p>}
        <ul className="rows">{office.people.map((p, i) => (
          <li key={i}><span className="row-main"><strong>{p.you ? t('people.you', { who: p.name ?? t('people.unnamed') }) : p.name ?? t('people.unnamed')}</strong> {t(`office.${p.officeRole}`)}</span></li>
        ))}</ul>
      </section>
    )}
  </>;
}

export function Maintenance({ identity, vehicleId, services, onSaved }: { identity: Identity; vehicleId: string; services: Service[]; onSaved: () => void }) {
  const { t } = useLang();
  const date = useDay();
  const id = useRef<string | null>(null); // kept through a failed save
  const [dueOn, setDueOn] = useState('');
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<Msg | null>(null);
  const mine = services.filter(s => s.vehicleId === vehicleId), today = schoolToday();
  const late = mine.filter(s => !s.doneOn && s.dueOn < today).length;
  async function save(s: Service, after?: () => void) {
    setBusy(true); setError(null);
    try { await ops.saveService(identity, s); after?.(); onSaved(); } catch (e) { setError(errorMsg(e)); } finally { setBusy(false); }
  }
  return (
    <details>
      <summary>{t('service.title')}{late > 0 && <> <span className="badge warn">{t('service.late')}</span></>}</summary>
      {mine.length === 0 && <p className="empty">{t('service.none')}</p>}
      {mine.length > 0 && <ul className="rows">{mine.map(s => (
        <li key={s.id}><span className="row-main">{s.doneOn ? <span className="muted">{t('service.doneOn', { note: s.note, date: date(s.doneOn) })}</span> : <><strong>{s.note}</strong> {date(s.dueOn)} {s.dueOn < today && <span className="badge warn">{t('service.late')}</span>}</>}</span>
          {!s.doneOn && <button type="button" disabled={busy} aria-label={t('service.doneLabel', { note: s.note })} onClick={() => void save({ ...s, doneOn: today })}>{t('service.done')}</button>}</li>
      ))}</ul>}
      <form onSubmit={e => { e.preventDefault(); void save({ id: id.current ??= crypto.randomUUID(), vehicleId, dueOn, note: note.trim(), doneOn: null }, () => { id.current = null; setDueOn(''); setNote(''); }); }}>
        <label>{t('service.note')} <input required maxLength={200} value={note} onChange={e => setNote(e.target.value)} /></label>
        <label>{t('service.due')} <input type="date" required value={dueOn} onChange={e => setDueOn(e.target.value)} /></label>
        <button type="submit" disabled={busy || !note.trim()}>{t('service.add')}</button>
      </form>
      {error && <p role="alert">{show(t, error)}</p>}
    </details>
  );
}
