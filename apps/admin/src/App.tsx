import { SchoolPicker, useActiveSchool } from './auth-gate.tsx';
import { Fragment, useEffect, useRef, useState, type FormEvent, type KeyboardEvent } from 'react';
import { schoolToday } from '../../../packages/api-client/src/service-date.ts';
import { localToday, watchNewDay } from '../../../packages/ui/today.ts';
import { listAssignments, listCrew, listRoster, listTrips, listVehicles, ops, publishTrip, repeatTrips, type CrewMember, type Holiday, type Identity, type Office, type RepeatResult, type Route, type Staff, type Student, type TripRow, type Vehicle } from './api.ts';
import { ApiError } from '../../../packages/api-client/src/index.ts';
import { FleetPanel, hasActiveDevice, trackersLost } from './FleetPanel.tsx';
import { RoutesPanel } from './RoutesPanel.tsx';
import { CardsPanel } from './CardsPanel.tsx';
import { ImportPanel } from './ImportPanel.tsx';
import { InvitePanel } from './InvitePanel.tsx';
import { PeoplePanel } from './PeoplePanel.tsx';
import { PanicPanel } from './PanicPanel.tsx';
import { TripActions } from './TripActions.tsx';
import { AttendancePanel } from './AttendancePanel.tsx';
import { boardCounts, boardOrder, dueTime, type Need, needOf, schoolClock } from './board-model.ts';
import { CompliancePanel } from './CompliancePanel.tsx';
import { LiveAlerts, LiveMap, useLive } from './LivePanel.tsx';
import { AnnouncementsPanel, ComplaintsPanel } from './MessagesPanel.tsx';
import { SchoolPanel, StaffPanel, StudentsPanel } from './RecordsPanels.tsx';
import { HolidaysPanel, OfficePanel, RouteChangesPanel } from './PlanningPanels.tsx';
import { ReportsPanel } from './ReportsPanel.tsx';
import { useLang } from './lang.tsx';
import { errorMsg, msg, show, statusMsg, type Msg } from './messages.ts';
import { isLang, LANGS, locale, type Lang } from '../../../packages/i18n/src/index.ts';
import type { AdminKey } from '../../../packages/i18n/src/admin.ts';

function within<T>(ms: number, work: Promise<T>): Promise<T> {
  let timer: ReturnType<typeof setTimeout>;
  const late = new Promise<never>((_, reject) => { timer = setTimeout(() => reject(new TypeError('timeout')), ms); });
  return Promise.race([work, late]).finally(() => clearTimeout(timer));
}

const tripLabel = (trip: TripRow) => trip.routeName ?? trip.tripId.slice(0, 8);
const BOARD_POLL_MS = 30_000;
const BOARD_TIMEOUT_MS = 20_000;
const FLEET_TIMEOUT_MS = 10_000;
const BOARD_STALE_MS = 90_000;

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

export const TABS = ['today', 'messages', 'routes', 'buses', 'students', 'invites', 'people', 'reports', 'compliance', 'school'] as const;
export type Tab = typeof TABS[number];
const TAB_LABEL: Record<Tab, AdminKey> = {
  today: 'tab.today', routes: 'tab.routes', buses: 'tab.buses', students: 'tab.students', invites: 'tab.invites', people: 'tab.people', compliance: 'tab.compliance',
  messages: 'tab.messages', reports: 'tab.reports', school: 'tab.school',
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
  const [addOpen, setAddOpen] = useState<boolean | null>(null); // null: not decided until the day has loaded
  const addInUse = useRef(false); // opened or typed in by hand, so changing the date keeps it open
  const [dateText, setDateText] = useState(serviceDate); // what the date field holds while being typed
  const addButton = useRef<HTMLButtonElement>(null);
  const [checked, setChecked] = useState<{ date: string; time: string } | null>(null); // the school's clock at the last good read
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
  // The field empties first, and it is required, so the previous route's list can never be
  // published on this one. Only the latest choice may fill it.
  const routePick = useRef(0);
  const filled = useRef<{ bus?: string; crew?: string }>({}); // what the last route filled in, cleared with it
  const [routeFill, setRouteFill] = useState<'loading' | 'filled' | 'empty' | 'failed' | null>(null);
  async function chooseRoute(id: string) {
    setRouteId(id);
    const mine = ++routePick.current;
    setRouteFill(id ? 'loading' : null);
    setStudentIds('');
    if (!id) return;
    // The route's usual bus and its driver; the office can still change both.
    const usual = vehicles.find(v => v.routeId === id && v.active !== false);
    const driver = usual && staff?.find(s => s.vehicleId === usual.id && s.kind === 'driver' && s.active && crew.some(c => c.userId === s.userId));
    if (usual) { setVehicleId(usual.id); if (!hasActiveDevice(usual)) setSource('phone'); } else if (vehicleId === filled.current.bus) setVehicleId('');
    if (driver?.userId) setCrewId(driver.userId); else if (crewId && crewId === filled.current.crew) setCrewId('');
    filled.current = { bus: usual?.id, crew: driver?.userId ?? undefined };
    try {
      const assigned = await listAssignments(identity, id);
      if (mine !== routePick.current) return;
      setStudentIds(assigned.map(a => a.studentId).join(', '));
      setRouteFill(assigned.length ? 'filled' : 'empty');
    } catch { if (mine === routePick.current) setRouteFill('failed'); }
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
  const [error, setError] = useState<Msg | null>(null); // a refused publish or copy
  const [loadError, setLoadError] = useState<Msg | null>(null);
  const [publishing, setPublishing] = useState(false);
  const [loading, setLoading] = useState(false);
  const [routes, setRoutes] = useState<Route[]>([]);
  const [routeId, setRouteId] = useState('');
  const [vehicles, setVehicles] = useState<Vehicle[]>([]);
  const [fleet, setFleet] = useState<Vehicle[] | null>(null); // buses as read with the board; null: that read failed
  const [source, setSource] = useState<'phone' | 'device'>('phone');
  const [vehicleId, setVehicleId] = useState('');
  const usable = vehicles.filter(v => v.active !== false);
  const tracked = usable.filter(hasActiveDevice);
  const studentCount = studentIds.split(',').filter(s => s.trim()).length;
  const seats = vehicles.find(v => v.id === vehicleId)?.capacity;
  const [staff, setStaff] = useState<Staff[] | null>(null);
  const loadStaff = () => { void ops.listStaff(identity).then(s => { setStaff(s); setStaffFailed(false); }, () => setStaffFailed(true)); };
  const [staffFailed, setStaffFailed] = useState(false);
  useEffect(() => { setStaff(null); loadStaff(); }, [identity]); // eslint-disable-line react-hooks/exhaustive-deps
  // What this account may do, and the school's holidays. Both only add a line; the server decides.
  const [office, setOffice] = useState<Office | null>(null);
  const [holidays, setHolidays] = useState<Holiday[]>([]);
  useEffect(() => {
    let on = true;
    setOffice(null); setHolidays([]);
    ops.getOffice(identity).then(o => { if (on) setOffice(o); }, () => {});
    ops.listHolidays(identity).then(h => { if (on) setHolidays(h); }, () => {});
    return () => { on = false; };
  }, [identity]);
  const holiday = holidays.find(h => h.day === serviceDate);
  const live = useLive(identity, tab === 'today' && identity.role === 'dispatcher');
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
        ...(source === 'device' ? { locationSource: 'device' as const } : {}), ...(vehicleId ? { vehicleId } : {}) });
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
    // The form stays open: the office often adds several trips in a row.
    if (published) await loadBoard();
  }

  // The board follows the chosen date, so the office sees today without pressing Refresh.
  useEffect(() => { setTrips(null); setChecked(null); lastOk.current = 0; setStale(false); setAddOpen(addInUse.current ? true : null); setDateText(serviceDate); setError(null); setMessage(null); setRepeatNote([]); setPendingCopy(null); repeatSeq.current++; setRepeating(false); void loadBoard(); }, [serviceDate, identity.school, identity.user, identity.role]); // eslint-disable-line react-hooks/exhaustive-deps

  // Copy the last school day's trips onto the chosen date. First a preview the clerk confirms
  // (source day, count, trips already there); repeating twice copies nothing new. A reply for a
  // date the clerk has since left is dropped.
  async function onRepeat(confirm: boolean) {
    const mine = ++repeatSeq.current;
    setRepeating(true);
    setRepeatNote([]);
    setError(null);
    try {
      const r = await repeatTrips(identity, serviceDate, !confirm,
        confirm ? pendingCopy?.fromDate ?? undefined : copyFrom || undefined); // confirm the day the question named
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
        setAddOpen(false);
        addInUse.current = false;
        addButton.current?.focus(); // the confirm button just pressed is gone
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

  // Only the latest board request may write: an older date's late reply is dropped. The date and
  // identity are read when the request starts, so a publish that finishes after the clerk has moved
  // to another day refreshes the day on screen.
  const boardLoad = useRef(0);
  const pending = useRef(false);
  const lastOk = useRef(0);
  const view = useRef({ identity, serviceDate });
  view.current = { identity, serviceDate };
  async function loadBoard(quiet = false) {
    if (quiet && pending.current) return;
    const mine = ++boardLoad.current;
    const at = view.current;
    pending.current = true;
    if (!quiet) { setLoading(true); setLoadError(null); }
    try {
      // Read together, so what the board says about trackers is never older than its trips. A failed
      // bus list does not hold up the trips; the board says what it cannot tell.
      const [list, buses] = await Promise.all([within(BOARD_TIMEOUT_MS, listTrips(at.identity, at.serviceDate)),
        within(FLEET_TIMEOUT_MS, listVehicles(at.identity)).catch(() => null)]);
      if (mine !== boardLoad.current) return;
      lastOk.current = Date.now();
      setTrips(list); setFleet(buses); setChecked({ date: schoolToday(), time: schoolClock() }); setStale(false); setLoadError(null);
      // An empty day opens the form, since adding trips is the only thing to do there. Once open it
      // stays open, so a colleague's trip arriving does not close it on someone typing.
      setAddOpen(o => o ?? list.length === 0);
    } catch (e) {
      if (mine !== boardLoad.current) return;
      setStale(true);
      if (!quiet) setLoadError(errorMsg(e));
    } finally {
      if (mine === boardLoad.current) { pending.current = false; setLoading(false); }
    }
  }

  // Today's board refreshes by itself and as soon as someone returns to it. If it cannot, the last
  // board stays and says when it was read.
  useEffect(() => {
    if (tab !== 'today') return;
    const tick = () => {
      if (document.hidden || view.current.serviceDate !== schoolToday()) return;
      if (lastOk.current && Date.now() - lastOk.current > BOARD_STALE_MS) setStale(true);
      void loadBoard(true);
    };
    tick();
    const timer = setInterval(tick, BOARD_POLL_MS);
    document.addEventListener('visibilitychange', tick);
    return () => { clearInterval(timer); document.removeEventListener('visibilitychange', tick); };
  }, [tab]); // eslint-disable-line react-hooks/exhaustive-deps

  // The sentence describes the board as it was read, so it is judged by the clock of that reading.
  const now = checked?.date === serviceDate ? checked.time : null;
  const onBus = (trip: TripRow) => fleet?.find(v => v.id === trip.vehicleId);
  const board = (trips ?? []).map(trip => {
    const v = onBus(trip);
    return trip.locationSource === 'device' && v && trackersLost(v) ? { ...trip, signalLost: true } : trip;
  });
  const counts = boardCounts(board, now);
  const adding = addOpen ?? false;
  const ordered = boardOrder(board, now);
  const named = (need: Need, key: AdminKey) => { const trip = ordered.find(x => needOf(x, now) === need)!; return t(key, { trip: tripLabel(trip), time: dueTime(trip) ?? '' }); };
  const needs = [
    counts.lost && (counts.lost === 1 ? named('lost', 'board.now.lost') : t('board.now.lostMany', { n: counts.lost })),
    counts.late && (counts.late > 1 ? t('board.now.lateMany', { n: counts.late }) : counts.lost ? t('board.now.lateOne') : named('notStarted', 'board.now.late')),
  ].filter(Boolean).join(', ');
  const next = ordered.find(trip => trip.status === 'scheduled' && dueTime(trip));
  const firstStart = next && dueTime(next);
  const line = !trips?.length ? t('board.empty')
    : needs ? needs
      : counts.active ? t(counts.active === 1 ? 'board.now.active.one' : 'board.now.active', { n: counts.active })
        : counts.scheduled && serviceDate < schoolToday() ? t('board.now.past', { n: counts.scheduled })
          : counts.scheduled ? (firstStart ? now && firstStart <= now ? t('board.now.due', { trip: tripLabel(next), time: firstStart }) : t(serviceDate > schoolToday() ? 'board.now.first' : 'board.now.next', { time: firstStart }) : t('board.now.noTime'))
            : t(!counts.completed ? 'board.now.cancelled' : counts.cancelled ? 'board.now.over' : 'board.now.done');
  const readAt = checked ? (checked.date === schoolToday() ? checked.time : `${formatDate(checked.date, lang)}, ${checked.time}`) : '';
  // On a bus with a tracker, a silent phone is not flagged (ADR 0017) and a unit that reports without
  // a position counts as heard from. Name those trips, so a calm sentence is not read as covering them.
  const unwatched = ordered.filter(trip => { const v = onBus(trip); return trip.status === 'active' && needOf(trip, now) !== 'lost' && v && hasActiveDevice(v); });
  const trackersUnknown = fleet === null && ordered.some(trip => trip.status === 'active' && trip.vehicleId);

  return (
    <main>
      <header>
        <h1>{t('app.title')}</h1>
        <LangPicker />
      </header>
      {identity.role === 'dispatcher' && <PanicPanel identity={identity} />}

      <SchoolPicker />
      {office && office.you !== 'admin' && <p className="muted">{t(office.you === 'viewer' ? 'office.viewing' : 'office.limited')}</p>}
      <nav className="tabs" role="tablist" aria-label={t('tab.region')} onKeyDown={onTabKey}>
        {TABS.map(id => (
          <button key={id} type="button" role="tab" id={'tab-' + id} aria-controls={'panel-' + id}
            aria-selected={tab === id} tabIndex={tab === id ? 0 : -1} onClick={() => setTab(id)}>{t(TAB_LABEL[id])}</button>
        ))}
      </nav>
      <div role="tabpanel" id="panel-today" aria-labelledby="tab-today" className="panel" hidden={tab !== 'today'}>
      <LiveAlerts identity={identity} state={live} />
      <section aria-label={t('board.region')} className="board">
        <div className="board-top">
          <div className="board-now">
            <h2 id="board-heading">{t('board.title', { date: formatDate(serviceDate, lang) })}</h2>
            {trips && <p className={'now' + (stale ? ' old' : counts.lost ? ' urgent' : counts.late ? ' late' : '')}>{stale ? t('board.asOf', { time: readAt, line }) : line}</p>}
            {trips && trips.length > 0 && <p className="muted">{[counts.active && t('board.count.active', { n: counts.active }), counts.scheduled && serviceDate >= schoolToday() && t('board.count.scheduled', { n: counts.scheduled }), counts.completed && t('board.count.completed', { n: counts.completed }), counts.cancelled && t('board.count.cancelled', { n: counts.cancelled }), counts.noTime && t('board.count.noTime', { n: counts.noTime })].filter(Boolean).join(', ')}</p>}
            {holiday && <p className="stale-note">{t('holiday.today', { date: formatDate(serviceDate, lang), name: holiday.name })}</p>}
            {unwatched.length > 0 && <p className="muted">{t('board.unwatched', { trips: unwatched.map(tripLabel).join(', ') })}</p>}
            {trackersUnknown && <p className="muted">{t('board.unwatchedUnknown')}</p>}
            {checked && <p className={stale ? 'stale-note' : 'muted'}>{t(stale ? 'board.notUpdating' : 'board.checked', { time: readAt })}</p>}
            {/* Announced when what needs attention changes, not on every refresh. */}
            <p role="status" className="sr-only">{[stale && checked && t('board.notUpdating', { time: readAt }), needs].filter(Boolean).join(' ')}</p>
          </div>
          <div className="board-tools">
            <label className="field">{t('publish.date')} <input type="date" value={dateText} onChange={e => { setDateText(e.target.value); if (e.target.value >= '2000') setServiceDate(e.target.value); }} onBlur={() => setDateText(serviceDate)} required /></label>
            <button type="button" onClick={() => { setError(null); void loadBoard(); }} disabled={loading}>{t(loading ? 'status.loading' : 'board.refresh')}</button>
            <button type="button" ref={addButton} className={adding ? undefined : 'primary'} aria-expanded={adding} aria-controls="add-trips" onClick={() => { addInUse.current = !adding; setAddOpen(!adding); }}>{t(adding ? 'board.addClose' : 'board.add')}</button>
          </div>
        </div>
        <p role="alert">{show(t, loadError)}</p>
        <div id="add-trips" className="add-trips" hidden={!adding} onChange={() => { addInUse.current = true; }}>
          <div className="add-copy">
            <h3>{t('board.copyTitle')}</h3>
            <p className="muted">{t('board.copyHint')}</p>
            <label className="field">{t('board.copyFrom')} <input type="date" value={copyFrom} max={serviceDate} disabled={repeating} onChange={e => { setCopyFrom(e.target.value); setPendingCopy(null); /* the question named the old day */ }} /></label>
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
              <label>{t('publish.students')} <input value={studentIds} onChange={e => { routePick.current++; setStudentIds(e.target.value); setRouteFill(f => (f === 'filled' ? f : null)); /* typed by hand: no note, and no Retry to wipe it */ }} required aria-describedby={routeFill ? 'students-from-route' : undefined} /></label>{' '}
              <small id="students-from-route" role="status" className={routeFill === 'failed' ? 'stale-note' : 'muted'} style={{ flexBasis: '100%' }}>
                {routeFill && t(routeFill === 'loading' ? 'status.loading' : routeFill === 'failed' ? 'publish.routeFailed' : routeFill === 'empty' ? 'publish.routeEmpty' : 'publish.fromRoute')}
                {routeFill === 'failed' && <> <button type="button" onClick={() => void chooseRoute(routeId)}>{t('action.retry')}</button></>}
              </small>
              <label>{t('publish.source')}{' '}
                <select value={source} onChange={e => { setSource(e.target.value as 'phone' | 'device'); if (e.target.value === 'device' && !tracked.some(v => v.id === vehicleId)) setVehicleId(''); }}>
                  <option value="phone">{t('publish.sourcePhone')}</option>
                  <option value="device" disabled={tracked.length === 0}>{t(tracked.length === 0 ? 'publish.sourceDeviceNone' : 'publish.sourceDevice')}</option>
                </select>
              </label>{' '}
              {usable.length > 0 && (
                <label>{t('publish.bus')}{' '}
                  <select value={vehicleId} onChange={e => setVehicleId(e.target.value)} required={source === 'device'}>
                    <option value="">{t(source === 'device' ? 'publish.chooseBus' : 'publish.noBus')}</option>
                    {(source === 'device' ? tracked : usable).map(v => <option key={v.id} value={v.id}>{v.registration}</option>)}
                  </select>
                </label>
              )}{' '}
              {!!seats && studentCount > seats && <small role="status" className="stale-note" style={{ flexBasis: '100%' }}>{t('publish.overCapacity', { n: studentCount, seats })}</small>}
              <button type="submit" disabled={publishing || (source === 'device' && !vehicleId)}>{t(publishing ? 'publish.busy' : 'publish.submit')}</button>
            </form>
          </div>
        </div>
        <p role="status" className="done-note">{show(t, message)}</p>
        <p role="alert">{show(t, error)}</p>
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
              {ordered.map(trip => { const need = needOf(trip, now); const label = tripLabel(trip); const open = attendanceFor === trip.tripId; return (
                <Fragment key={trip.tripId}>
                <tr className={need ?? undefined}>
                  <td className="num">{trip.plannedStart ?? '-'}</td>
                  <td className="trip-name" title={trip.tripId}>{label}</td>
                  <td>{trip.crewName ?? '-'}</td>
                  <td className={trip.vehicleRegistration ? 'reg' : undefined}>{trip.vehicleRegistration && <>{trip.vehicleRegistration} </>}<small className="source">{t(trip.locationSource === 'device' ? 'board.tracker' : 'board.phone')}</small></td>
                  <td><span className={'badge ' + (trip.signalLost && trip.status === 'active' ? 'delayed' : STATUS_TONE[trip.status])}>{t(STATUS_LABEL[trip.status])}</span>
                    {need === 'lost' && <> <span className="badge lost">{t('actions.badge.signalLost')}</span></>}
                    {need === 'notStarted' && <> <span className="badge warn">{t('board.notStarted')}</span></>}</td>
                  <td>{trip.studentCount ?? trip.studentIds.length}{' '}
                    <button type="button" aria-expanded={open} aria-controls={open ? 'attendance-' + trip.tripId : undefined} aria-label={t(open ? 'attendance.hideFor' : 'attendance.showFor', { trip: label })}
                      onClick={() => setAttendanceFor(open ? null : trip.tripId)}>{t(open ? 'attendance.hide' : 'attendance.show')}</button></td>
                  <td><TripActions identity={identity} trip={trip} crew={crew} serviceDate={serviceDate} onChanged={() => loadBoard()} /></td>
                </tr>
                {open && <tr id={'attendance-' + trip.tripId}><td colSpan={7}><AttendancePanel identity={identity} tripId={trip.tripId} label={label} serviceDate={serviceDate} /></td></tr>}
                </Fragment>
              ); })}
            </tbody>
          </table>
        )}
      </section>
      <LiveMap state={live} />
      </div>
      <div role="tabpanel" id="panel-messages" aria-labelledby="tab-messages" className="panel" hidden={tab !== 'messages'}>
      {tab === 'messages' && <><ComplaintsPanel identity={identity} /><AnnouncementsPanel identity={identity} routes={routes} vehicles={usable} students={roster} /></>}
      </div>
      {rosterNote && <p role="status" style={{ color: 'var(--warn)' }}>{show(t, rosterNote)}</p>}
      <div role="tabpanel" id="panel-buses" aria-labelledby="tab-buses" className="panel" hidden={tab !== 'buses'}>
      <FleetPanel identity={identity} routes={routes} onVehicles={list => {
        setVehicles(list);
        if (vehicleId && !list.some(v => v.id === vehicleId && v.active !== false && (source === 'phone' || hasActiveDevice(v)))) setVehicleId('');
      }} />
      </div>
      <div role="tabpanel" id="panel-routes" aria-labelledby="tab-routes" className="panel" hidden={tab !== 'routes'}>
      <RoutesPanel identity={identity} students={roster} onRoutes={list => { setRoutes(list); if (routeId && !list.some(r => r.id === routeId)) void chooseRoute(''); }} />
      {tab === 'routes' && <RouteChangesPanel identity={identity} routes={routes} />}
      </div>
      <div role="tabpanel" id="panel-students" aria-labelledby="tab-students" className="panel" hidden={tab !== 'students'}>
      <ImportPanel identity={identity} onImported={() => setRosterVersion(v => v + 1)} />
      <CardsPanel students={roster} />
      <StudentsPanel identity={identity} students={roster} onSaved={() => setRosterVersion(v => v + 1)} />
      </div>
      <div role="tabpanel" id="panel-invites" aria-labelledby="tab-invites" className="panel" hidden={tab !== 'invites'}>
      <InvitePanel identity={identity} />
      </div>
      <div role="tabpanel" id="panel-people" aria-labelledby="tab-people" className="panel" hidden={tab !== 'people'}>
      {tab === 'people' && <><StaffPanel identity={identity} failed={staffFailed} staff={staff} vehicles={vehicles} crew={crew} onSaved={loadStaff} /><PeoplePanel identity={identity} /></>}
      </div>
      <div role="tabpanel" id="panel-reports" aria-labelledby="tab-reports" className="panel" hidden={tab !== 'reports'}>
      {tab === 'reports' && <ReportsPanel identity={identity} />}
      </div>
      <div role="tabpanel" id="panel-school" aria-labelledby="tab-school" className="panel" hidden={tab !== 'school'}>
      {tab === 'school' && <><SchoolPanel identity={identity} /><HolidaysPanel identity={identity} onHolidays={setHolidays} /><OfficePanel identity={identity} office={office} /></>}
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
