import { SchoolPicker, useActiveSchool } from './auth-gate.tsx';
import { Fragment, useEffect, useRef, useState, type FormEvent, type KeyboardEvent } from 'react';
import { schoolToday } from '../../../packages/api-client/src/service-date.ts';
import { localToday, watchNewDay } from '../../../packages/ui/today.ts';
import { listAssignments, listCrew, listRoster, listTrips, publishTrip, repeatTrips, type CrewMember, type Identity, type RepeatResult, type Route, type Student, type TripRow, type Vehicle } from './api.ts';
import { ApiError } from '../../../packages/api-client/src/index.ts';
import { FleetPanel, hasActiveDevice } from './FleetPanel.tsx';
import { RoutesPanel } from './RoutesPanel.tsx';
import { CardsPanel } from './CardsPanel.tsx';
import { ImportPanel } from './ImportPanel.tsx';
import { InvitePanel } from './InvitePanel.tsx';
import { PeoplePanel } from './PeoplePanel.tsx';
import { PanicPanel } from './PanicPanel.tsx';
import { TripActions } from './TripActions.tsx';
import { AttendancePanel } from './AttendancePanel.tsx';
import { boardCounts, boardOrder, needOf, schoolClock } from './board-model.ts';
import { CompliancePanel } from './CompliancePanel.tsx';
import { useLang } from './lang.tsx';
import { errorMsg, msg, show, statusMsg, type Msg } from './messages.ts';
import { isLang, LANGS, locale, type Lang } from '../../../packages/i18n/src/index.ts';
import type { AdminKey } from '../../../packages/i18n/src/admin.ts';

const tripLabel = (trip: TripRow) => trip.routeName ?? trip.tripId.slice(0, 8);
const BOARD_POLL_MS = 30_000;

const STATUS_LABEL: Record<TripRow['status'], AdminKey> = {
  scheduled: 'trip.scheduled',
  active: 'trip.active',
  completed: 'trip.completed',
  cancelled: 'trip.cancelled',
};

const STATUS_TONE: Record<TripRow['status'], string> = { scheduled: 'info', active: 'ok', completed: '', cancelled: 'bad' };

// A service date (YYYY-MM-DD) in the reader's language. Read as a local date, not UTC midnight.
function formatDate(date: string, lang: Lang): string {
  const [y, m, d] = date.split('-').map(Number);
  if (!y || !m || !d) return date;
  return new Date(y, m - 1, d).toLocaleDateString(locale(lang), { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' });
}

// The header language choice, with native names so each reader finds their own.
function LangPicker() {
  const { lang, t, setLang } = useLang();
  return (
    <label>{t('lang.label')}{' '}
      <select value={lang} onChange={e => { if (isLang(e.target.value)) setLang(e.target.value); }}>
        {LANGS.map(l => <option key={l.code} value={l.code}>{l.name}</option>)}
      </select>
    </label>
  );
}

export { localToday };

export const TABS = ['today', 'routes', 'buses', 'students', 'invites', 'people', 'compliance'] as const;
export type Tab = typeof TABS[number];
const TAB_LABEL: Record<Tab, AdminKey> = {
  today: 'tab.today', routes: 'tab.routes', buses: 'tab.buses', students: 'tab.students', invites: 'tab.invites', people: 'tab.people', compliance: 'tab.compliance',
};

function tabFromHash(): Tab {
  const h = typeof location === 'undefined' ? '' : location.hash.replace(/^#/, '');
  return (TABS as readonly string[]).includes(h) ? h as Tab : 'today';
}

export function App() {
  const { lang, t } = useLang();
  // Dev identity. The hosted build replaces this with a real Clerk session; the
  // whole bar below is gated on import.meta.env.DEV so it is stripped from prod.
  // Production: the school comes from the signed-in user's memberships; the user id from the token.
  const activeSchool = useActiveSchool();
  const [identity, setIdentity] = useState<Identity>(activeSchool ? { school: activeSchool, user: '', role: 'dispatcher' } : { school: 'school-a', user: 'dispatcher-a', role: 'dispatcher' });
  const [serviceDate, setServiceDate] = useState(schoolToday);
  const [plannedStart, setPlannedStart] = useState('');
  const [repeatNote, setRepeatNote] = useState<Msg[]>([]);
  const [repeating, setRepeating] = useState(false);
  const [pendingCopy, setPendingCopy] = useState<RepeatResult | null>(null);
  const [copyFrom, setCopyFrom] = useState(''); // empty: the last school day with trips
  const [addOpen, setAddOpen] = useState<boolean | null>(null); // null: open only when the day is empty
  const [checkedAt, setCheckedAt] = useState<string | null>(null);
  const [stale, setStale] = useState(false);
  const [attendanceFor, setAttendanceFor] = useState<string | null>(null);
  const repeatSeq = useRef(0);
  const [crewId, setCrewId] = useState(import.meta.env.DEV ? 'crew-a' : '');
  const [studentIds, setStudentIds] = useState(import.meta.env.DEV ? 'student-a' : '');
  const [tab, setTabState] = useState<Tab>(tabFromHash);
  function setTab(next: Tab) {
    setTabState(next);
    if (typeof history !== 'undefined') history.replaceState(null, '', '#' + next);
  }
  useEffect(() => {
    const onHash = () => setTabState(tabFromHash());
    window.addEventListener('hashchange', onHash);
    return () => window.removeEventListener('hashchange', onHash);
  }, []);
  // Choosing a route fills the students assigned to its stops, so the office does not type ids.
  // Only the latest choice may fill the field; a route with no students clears it, so the
  // previous route's list is never published on this one.
  const routePick = useRef(0);
  async function chooseRoute(id: string) {
    setRouteId(id);
    const mine = ++routePick.current;
    if (!id) return;
    try {
      const assigned = await listAssignments(identity, id);
      if (mine === routePick.current) setStudentIds(assigned.map(a => a.studentId).join(', '));
    } catch { /* keep what was typed; the route's list can be fetched by choosing it again */ }
  }
  const [crew, setCrew] = useState<CrewMember[]>([]);
  const [crewFailed, setCrewFailed] = useState(false);
  useEffect(() => {
    let live = true;
    listCrew(identity).then(list => { if (live) { setCrew(list); setCrewFailed(false); } }, () => { if (live) { setCrew([]); setCrewFailed(true); } });
    return () => { live = false; };
  }, [identity.school, identity.user, identity.role]); // eslint-disable-line react-hooks/exhaustive-deps
  // A tab left open overnight moves to the new day if it was showing the old one.
  useEffect(() => watchNewDay((previous, today) => setServiceDate(d => (d === previous ? today : d)), schoolToday), []);
  function onTabKey(event: KeyboardEvent<HTMLElement>) {
    const i = TABS.indexOf(tab);
    const next = event.key === 'ArrowRight' ? TABS[(i + 1) % TABS.length]
      : event.key === 'ArrowLeft' ? TABS[(i - 1 + TABS.length) % TABS.length]
        : event.key === 'Home' ? TABS[0] : event.key === 'End' ? TABS[TABS.length - 1] : null;
    if (!next) return;
    event.preventDefault();
    setTab(next);
    document.getElementById('tab-' + next)?.focus();
  }
  const [message, setMessage] = useState<Msg | null>(null);
  const [trips, setTrips] = useState<TripRow[] | null>(null);
  const [error, setError] = useState<Msg | null>(null);
  const [publishing, setPublishing] = useState(false);
  const [loading, setLoading] = useState(false);
  const [routes, setRoutes] = useState<Route[]>([]);
  const [routeId, setRouteId] = useState('');
  const [vehicles, setVehicles] = useState<Vehicle[]>([]);
  const [source, setSource] = useState<'phone' | 'device'>('phone');
  const [vehicleId, setVehicleId] = useState('');
  const tracked = vehicles.filter(hasActiveDevice);
  const [roster, setRoster] = useState<Student[]>([]);
  const [rosterNote, setRosterNote] = useState<Msg | null>(null);
  const [rosterVersion, setRosterVersion] = useState(0);
  useEffect(() => {
    let live = true;
    listRoster(identity).then(
      r => { if (live) { setRoster(r.students); setRosterNote(r.truncated ? msg('roster.truncated', { n: 5000 }) : null); } },
      () => { if (live) { setRoster([]); setRosterNote(msg('roster.loadFailed')); } },
    );
    return () => { live = false; };
  }, [identity.school, identity.user, identity.role, rosterVersion]); // eslint-disable-line react-hooks/exhaustive-deps

  async function onPublish(event: FormEvent) {
    event.preventDefault();
    if (publishing) return;
    setPublishing(true);
    setMessage(null);
    setError(null);
    let published = false;
    try {
      const students = studentIds.split(',').map(s => s.trim()).filter(Boolean);
      const result = await publishTrip(identity, { tripId: crypto.randomUUID(), serviceDate, crewId, studentIds: students, ...(routeId ? { routeId } : {}),
        ...(plannedStart ? { plannedStart } : {}),
        ...(source === 'device' ? { locationSource: 'device' as const, vehicleId } : {}) });
      published = result.status === 201 || result.status === 200;
      if (result.status === 201) setMessage(msg('publish.done', { id: result.body.tripId ?? '' }));
      else if (result.status === 200) setMessage(msg('publish.same', { id: result.body.tripId ?? '' }));
      else {
        // The server's reason names what is wrong ("Vehicle is unavailable"); a 409 has its own wording.
        const reason = (result.body as { error?: unknown }).error;
        const m = statusMsg(result.status, 'publish.conflict');
        setError(result.status !== 409 && typeof reason === 'string' && reason ? { ...m, detail: reason.length > 200 ? reason.slice(0, 199) + '…' : reason } : m);
      }
    } catch (publishError) {
      setError(errorMsg(publishError));
    } finally {
      setPublishing(false);
    }
    // Refresh the board only after a publish: loading it clears the error line, which would hide why
    // a publish was refused.
    if (published) { setAddOpen(null); await loadBoard(); }
  }

  // The board follows the chosen date, so the office sees today without pressing Refresh.
  useEffect(() => { setTrips(null); setCheckedAt(null); setStale(false); setAddOpen(null); setRepeatNote([]); setPendingCopy(null); repeatSeq.current++; setRepeating(false); void loadBoard(); }, [serviceDate, identity.school, identity.user, identity.role]); // eslint-disable-line react-hooks/exhaustive-deps

  // Copy the last school day's trips onto the chosen date. First a preview the clerk confirms
  // (source day, count, trips already there); repeating twice copies nothing new. A reply for a
  // date the clerk has since left is dropped.
  async function onRepeat(confirm: boolean) {
    const mine = ++repeatSeq.current;
    setRepeating(true);
    setRepeatNote([]);
    setError(null);
    try {
      const r = await repeatTrips(identity, serviceDate, !confirm, copyFrom || undefined);
      if (mine !== repeatSeq.current) return;
      const skipped = r.skipped.filter(s => s.reason !== 'alreadyRepeated').length;
      const skippedNote = skipped ? [msg('board.repeatSkipped', { n: skipped })] : [];
      if (r.fromDate === null || (!confirm && r.created === 0)) {
        setPendingCopy(null);
        setRepeatNote(r.fromDate === null ? [msg('board.repeatNone')] : [msg('board.repeated', { n: 0, date: formatDate(r.fromDate, lang) }), ...skippedNote]);
      } else if (!confirm) {
        setPendingCopy(r);
      } else {
        setPendingCopy(null);
        setRepeatNote([msg('board.repeated', { n: r.created, date: formatDate(r.fromDate, lang) }), ...skippedNote]);
        setAddOpen(null);
        await loadBoard();
      }
    } catch (repeatError) {
      if (mine !== repeatSeq.current) return;
      setPendingCopy(null);
      setError(repeatError instanceof ApiError && repeatError.status === 409 ? msg('board.repeatPast') : errorMsg(repeatError));
    } finally {
      if (mine === repeatSeq.current) setRepeating(false);
    }
  }

  // Only the latest board request may write: an older date's late reply is dropped.
  const boardLoad = useRef(0);
  async function loadBoard() {
    const mine = ++boardLoad.current;
    setLoading(true);
    setError(null);
    try {
      const list = await listTrips(identity, serviceDate);
      if (mine === boardLoad.current) { setTrips(list); setCheckedAt(schoolClock()); setStale(false); }
    } catch (loadError) {
      if (mine === boardLoad.current) setError(errorMsg(loadError));
    } finally {
      if (mine === boardLoad.current) setLoading(false);
    }
  }

  // Today's board refreshes by itself, so the status line is never an old answer. A failed refresh
  // keeps the last board and says since when it has not updated.
  useEffect(() => {
    if (tab !== 'today' || serviceDate !== schoolToday()) return;
    const timer = setInterval(() => {
      if (document.hidden || loading) return;
      const mine = ++boardLoad.current;
      listTrips(identity, serviceDate).then(
        list => { if (mine === boardLoad.current) { setTrips(list); setCheckedAt(schoolClock()); setStale(false); } },
        () => { if (mine === boardLoad.current) setStale(true); },
      );
    }, BOARD_POLL_MS);
    return () => clearInterval(timer);
  }, [tab, serviceDate, loading, identity.school, identity.user, identity.role]); // eslint-disable-line react-hooks/exhaustive-deps

  const now = serviceDate === schoolToday() ? schoolClock() : null;
  const counts = boardCounts(trips ?? [], now);
  // An empty day opens the form, since adding trips is the only thing to do there.
  const adding = addOpen ?? trips?.length === 0;
  const firstStart = boardOrder((trips ?? []).filter(trip => trip.status === 'scheduled'), null)[0]?.plannedStart;
  const firstNeed = boardOrder(trips ?? [], now).find(trip => needOf(trip, now));
  const urgent = (trips ?? []).some(trip => needOf(trip, now) === 'lost');
  const nowLine = !trips?.length ? t('board.empty')
    : firstNeed ? (counts.needs > 1 ? t('board.now.needs', { n: counts.needs })
      : t(needOf(firstNeed, now) === 'lost' ? 'board.now.lost' : 'board.now.late', { trip: tripLabel(firstNeed), time: firstNeed.plannedStart ?? '' }))
      : counts.active ? t(counts.active === 1 ? 'board.now.active.one' : 'board.now.active', { n: counts.active })
        : counts.scheduled ? (firstStart ? t('board.now.next', { time: firstStart }) : t('board.now.waiting'))
          : t(counts.completed ? 'board.now.done' : 'board.now.cancelled');

  return (
    <main>
      <header>
        <h1>{t('app.title')}</h1>
        <LangPicker />
      </header>
      {identity.role === 'dispatcher' && <PanicPanel identity={identity} />}

      <SchoolPicker />
      <nav className="tabs" role="tablist" aria-label={t('tab.region')} onKeyDown={onTabKey}>
        {TABS.map(id => (
          <button key={id} type="button" role="tab" id={'tab-' + id} aria-controls={'panel-' + id}
            aria-selected={tab === id} tabIndex={tab === id ? 0 : -1} onClick={() => setTab(id)}>{t(TAB_LABEL[id])}</button>
        ))}
      </nav>
      <div role="tabpanel" id="panel-today" aria-labelledby="tab-today" className="panel" hidden={tab !== 'today'}>
      <section aria-label={t('board.region')} className="board">
        <div className="board-top">
          <div className="board-now">
            <h2 id="board-heading">{t('board.title', { date: formatDate(serviceDate, lang) })}</h2>
            {trips && <p className={'now' + (urgent ? ' urgent' : counts.needs ? ' late' : '')}>{nowLine}</p>}
            {trips && trips.length > 0 && <p className="muted">{[counts.active && t('board.count.active', { n: counts.active }), counts.scheduled && t('board.count.scheduled', { n: counts.scheduled }), counts.completed && t('board.count.completed', { n: counts.completed }), counts.cancelled && t('board.count.cancelled', { n: counts.cancelled })].filter(Boolean).join(', ')}</p>}
            {checkedAt && <p className={stale ? 'stale-note' : 'muted'}>{t(stale ? 'board.notUpdating' : 'board.checked', { time: checkedAt })}</p>}
          </div>
          <div className="board-tools">
            <label className="field">{t('publish.date')} <input type="date" value={serviceDate} onChange={e => { if (e.target.value) setServiceDate(e.target.value); }} required /></label>
            <button type="button" onClick={loadBoard} disabled={loading}>{t(loading ? 'status.loading' : 'board.refresh')}</button>
            <button type="button" className={adding ? undefined : 'primary'} aria-expanded={adding} aria-controls="add-trips" onClick={() => setAddOpen(!adding)}>{t(adding ? 'board.addClose' : 'board.add')}</button>
          </div>
        </div>
        <p role="status" className="done-note">{show(t, message)}</p>
        <p role="alert">{show(t, error)}</p>
        <div id="add-trips" className="add-trips" hidden={!adding}>
          <div className="add-copy">
            <h3>{t('board.copyTitle')}</h3>
            <p className="muted">{t('board.copyHint')}</p>
            <label className="field">{t('board.copyFrom')} <input type="date" value={copyFrom} max={serviceDate} onChange={e => setCopyFrom(e.target.value)} /></label>
            <button type="button" onClick={() => onRepeat(false)} disabled={repeating || pendingCopy !== null}>{t(repeating ? 'board.repeating' : copyFrom ? 'board.repeatFrom' : 'board.repeat')}</button>
          </div>
          <div className="add-new">
            <h3>{t('publish.title')}</h3>
            <form onSubmit={onPublish}>
              <label>{t('publish.time')} <input type="time" value={plannedStart} onChange={e => setPlannedStart(e.target.value)} /></label>{' '}
              <label>{t('publish.route')}{' '}
                <select value={routeId} onChange={e => { void chooseRoute(e.target.value); }}>
                  <option value="">{t('publish.noRoute')}</option>
                  {routes.map(r => <option key={r.id} value={r.id}>{r.name}</option>)}
                </select>
              </label>{' '}
              {crew.length > 0 ? (
                <label>{t('publish.crew')}{' '}
                  <select value={crewId} onChange={e => setCrewId(e.target.value)} required>
                    <option value="">{t('publish.chooseCrew')}</option>
                    {crewId && !crew.some(c => c.userId === crewId) && <option value={crewId}>{crewId}</option>}
                    {crew.map(c => <option key={c.userId} value={c.userId}>{c.name ? (crew.filter(o => o.name === c.name).length > 1 ? `${c.name} (${c.userId.slice(-4)})` : c.name) : c.userId}</option>)}
                  </select>
                </label>
              ) : (
                <label>{t('publish.crew')} <input value={crewId} onChange={e => setCrewId(e.target.value)} required aria-describedby="crew-hint" /></label>
              )}{' '}
              {crew.length === 0 && <small id="crew-hint" className="muted" style={{ flexBasis: '100%' }}>{t(crewFailed ? 'publish.crewFailed' : 'publish.crewHint')}</small>}
              <label>{t('publish.students')} <input value={studentIds} onChange={e => { routePick.current++; setStudentIds(e.target.value); }} required aria-describedby={routeId ? 'students-from-route' : undefined} /></label>{' '}
              {routeId && <small id="students-from-route" className="muted" style={{ flexBasis: '100%' }}>{t('publish.fromRoute')}</small>}
              <label>{t('publish.source')}{' '}
                <select value={source} onChange={e => setSource(e.target.value as 'phone' | 'device')}>
                  <option value="phone">{t('publish.sourcePhone')}</option>
                  <option value="device" disabled={tracked.length === 0}>{t(tracked.length === 0 ? 'publish.sourceDeviceNone' : 'publish.sourceDevice')}</option>
                </select>
              </label>{' '}
              {source === 'device' && (
                <label>{t('publish.bus')}{' '}
                  <select value={vehicleId} onChange={e => setVehicleId(e.target.value)} required>
                    <option value="">{t('publish.chooseBus')}</option>
                    {tracked.map(v => <option key={v.id} value={v.id}>{v.registration}</option>)}
                  </select>
                </label>
              )}{' '}
              <button type="submit" disabled={publishing || (source === 'device' && !vehicleId)}>{t(publishing ? 'publish.busy' : 'publish.submit')}</button>
            </form>
          </div>
        </div>
        {pendingCopy && pendingCopy.fromDate && (
          <div role="group" aria-label={t('board.repeat')} className="confirm-row">
            <p>{t('board.repeatAsk', { n: pendingCopy.created, from: formatDate(pendingCopy.fromDate, lang), date: formatDate(serviceDate, lang) })}
              {pendingCopy.existing > 0 && <> <strong>{t('board.repeatExisting', { n: pendingCopy.existing })}</strong></>}</p>
            <button type="button" className="primary" onClick={() => onRepeat(true)} disabled={repeating}>{t(repeating ? 'board.repeating' : 'board.repeatYes')}</button>{' '}
            <button type="button" onClick={() => setPendingCopy(null)} disabled={repeating}>{t('board.repeatBack')}</button>
          </div>
        )}
        <p role="status" className="muted">{repeatNote.map(m => show(t, m)).join(' ')}</p>
        {trips && trips.length > 0 && (
          <table aria-labelledby="board-heading">
            <caption className="sr-only">{t('board.caption')}</caption>
            <thead><tr><th>{t('board.time')}</th><th>{t('board.trip')}</th><th>{t('publish.crew')}</th><th>{t('board.bus')}</th><th>{t('board.status')}</th><th>{t('board.students')}</th><th>{t('actions.col')}</th></tr></thead>
            <tbody>
              {boardOrder(trips, now).map(trip => { const need = needOf(trip, now); const label = tripLabel(trip); const open = attendanceFor === trip.tripId; return (
                <Fragment key={trip.tripId}>
                <tr className={need ? 'needs' : undefined}>
                  <td className="num">{trip.plannedStart ?? '-'}</td>
                  <td className="trip-name" title={trip.tripId}>{label}</td>
                  <td>{trip.crewName ?? '-'}</td>
                  <td className={trip.vehicleRegistration ? 'reg' : undefined}>{trip.vehicleRegistration ?? t('board.phone')}</td>
                  <td><span className={'badge ' + (trip.signalLost && trip.status === 'active' ? 'delayed' : STATUS_TONE[trip.status])}>{t(STATUS_LABEL[trip.status])}</span>
                    {need === 'notStarted' && <> <span className="badge warn">{t('board.notStarted')}</span></>}</td>
                  <td>{trip.studentCount ?? trip.studentIds.length}{' '}
                    <button type="button" aria-expanded={open} aria-controls={open ? 'attendance-' + trip.tripId : undefined} aria-label={t(open ? 'attendance.hideFor' : 'attendance.showFor', { trip: label })}
                      onClick={() => setAttendanceFor(open ? null : trip.tripId)}>{t(open ? 'attendance.hide' : 'attendance.show')}</button></td>
                  <td><TripActions identity={identity} trip={trip} crew={crew} serviceDate={serviceDate} onChanged={loadBoard} /></td>
                </tr>
                {open && <tr id={'attendance-' + trip.tripId}><td colSpan={7}><AttendancePanel identity={identity} tripId={trip.tripId} label={label} /></td></tr>}
                </Fragment>
              ); })}
            </tbody>
          </table>
        )}
      </section>

      </div>
      {rosterNote && <p role="status" style={{ color: 'var(--warn)' }}>{show(t, rosterNote)}</p>}
      <div role="tabpanel" id="panel-buses" aria-labelledby="tab-buses" className="panel" hidden={tab !== 'buses'}>
      <FleetPanel identity={identity} onVehicles={list => {
        setVehicles(list);
        if (vehicleId && !list.some(v => v.id === vehicleId && hasActiveDevice(v))) setVehicleId('');
      }} />
      </div>
      <div role="tabpanel" id="panel-routes" aria-labelledby="tab-routes" className="panel" hidden={tab !== 'routes'}>
      <RoutesPanel identity={identity} students={roster} onRoutes={list => { setRoutes(list); if (routeId && !list.some(r => r.id === routeId)) setRouteId(''); }} />
      </div>
      <div role="tabpanel" id="panel-students" aria-labelledby="tab-students" className="panel" hidden={tab !== 'students'}>
      <ImportPanel identity={identity} onImported={() => setRosterVersion(v => v + 1)} />
      <CardsPanel students={roster} />
      </div>
      <div role="tabpanel" id="panel-invites" aria-labelledby="tab-invites" className="panel" hidden={tab !== 'invites'}>
      <InvitePanel identity={identity} />
      </div>
      <div role="tabpanel" id="panel-people" aria-labelledby="tab-people" className="panel" hidden={tab !== 'people'}>
      {tab === 'people' && <PeoplePanel identity={identity} />}
      </div>
      <div role="tabpanel" id="panel-compliance" aria-labelledby="tab-compliance" className="panel" hidden={tab !== 'compliance'}>
      {identity.role === 'dispatcher' && <CompliancePanel identity={identity} />}
      </div>
      {import.meta.env.DEV && (
        <section aria-label={t('dev.region')} className="dev-bar">
          <strong>{t('dev.title')}</strong>{' '}
          <label>{t('dev.school')} <input value={identity.school} onChange={e => setIdentity({ ...identity, school: e.target.value })} /></label>{' '}
          <label>{t('dev.user')} <input value={identity.user} onChange={e => setIdentity({ ...identity, user: e.target.value })} /></label>{' '}
          <label>{t('dev.role')}{' '}
            <select value={identity.role} onChange={e => setIdentity({ ...identity, role: e.target.value as Identity['role'] })}>
              <option value="dispatcher">dispatcher</option>
              <option value="crew">crew</option>
              <option value="guardian">guardian</option>
            </select>
          </label>
        </section>
      )}
    </main>
  );
}
