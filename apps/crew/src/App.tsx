import { SchoolPicker, useActiveSchool } from './auth-gate.tsx';
import { useEffect, useRef, useState } from 'react';
import { endTrip, listTrips, recordFix, startTrip, type Identity, type TripRow } from './api.ts';
import { Capture, type Point } from './capture.ts';
import { Boarding } from './Boarding.tsx';
import { PanicBanner } from './PanicBanner.tsx';
import { DelayReport } from './DelayReport.tsx';
import { stillOnBusText } from '../../../packages/api-client/src/boarding.ts';
import { ApiError, tripOver } from '../../../packages/api-client/src/index.ts';
import { LANGS, type Lang } from '../../../packages/i18n/src/index.ts';
import type { CrewKey, CrewT } from '../../../packages/i18n/src/crew.ts';
import { useLang } from './lang.tsx';
import { DutyCard, IssueReport, Sos, useDuty } from './Duty.tsx';
import { schoolToday } from '../../../packages/api-client/src/service-date.ts';
import { localToday, watchNewDay } from '../../../packages/ui/today.ts';

// Errors are kept as a key (translated when shown) or as the browser's own location message.
// detail: the server's own reason (English), shown after the translated line in every language,
// because it often says what to do ("Trip is not active").
type Problem = { key: CrewKey; vars?: Record<string, string | number>; detail?: string };
function problem(error: unknown): Problem {
  if (error instanceof ApiError) {
    if (error.status === 401) return { key: 'error.signIn' };
    const detail = (error.body as { error?: unknown } | null)?.error;
    return { key: 'error.generic', vars: { status: error.status }, detail: typeof detail === 'string' ? detail : undefined };
  }
  return { key: 'error.offline' };
}
const show = (t: CrewT, p: Problem | null) => (p ? t(p.key, p.vars) + (p.detail ? ` ${p.detail}` : '') : '');

type Session = { tripId: string; captureSession: string };

export { localToday };

export function App() {
  // Dev identity (crew). The hosted build replaces this with a Clerk session; the bar
  // is gated on import.meta.env.DEV so it never ships to production.
  // Production: the school comes from the signed-in user's memberships; the user id from the token.
  const activeSchool = useActiveSchool();
  const [identity, setIdentity] = useState<Identity>(activeSchool ? { school: activeSchool, user: '' } : { school: 'school-a', user: 'crew-a' });
  const [serviceDate, setServiceDate] = useState(schoolToday);
  const [trips, setTrips] = useState<TripRow[] | null>(null);
  const [tripsLoading, setTripsLoading] = useState(true);
  const [selected, setSelected] = useState('');
  const [session, setSession] = useState<Session | null>(null);
  const sessionRef = useRef<Session | null>(null);
  sessionRef.current = session;
  const [sent, setSent] = useState(0);
  const [done, setDone] = useState(false);
  const [error, setError] = useState<Problem | null>(null);
  const { lang, t, setLang } = useLang();
  const duty = useDuty(identity);
  const lastPoint = useRef<Point | null>(null);

  const capture = useRef<Capture | null>(null);
  // The chosen trip. A cancelled one cannot be started (ADR 0015); the server refuses it too.
  const chosen = trips?.find(trip => trip.tripId === (session?.tripId ?? selected));
  const cancelled = chosen?.status === 'cancelled';
  const canDelay = serviceDate === schoolToday() && (!!session || chosen?.status === 'scheduled' || chosen?.status === 'active');
  const watchId = useRef<number | null>(null);
  const wakeLock = useRef<WakeLockSentinel | null>(null);

  const loadVersion = useRef(0);
  async function loadTrips() {
    const version = ++loadVersion.current;
    setTrips(null);
    setSelected('');
    setError(null);
    setTripsLoading(true);
    try {
      const rows = await listTrips(identity, serviceDate);
      if (version !== loadVersion.current) return;
      setTrips(rows);
      setSelected(rows[0]?.tripId ?? '');
    } catch (loadError) {
      if (version === loadVersion.current) setError(problem(loadError));
    } finally {
      if (version === loadVersion.current) setTripsLoading(false);
    }
  }

  useEffect(() => { void loadTrips(); }, [serviceDate, identity.school, identity.user]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => () => stopWatch(), []); // clear the geolocation watch on unmount

  function stopWatch() {
    if (watchId.current !== null) {
      navigator.geolocation?.clearWatch(watchId.current);
      watchId.current = null;
    }
    void wakeLock.current?.release();
    wakeLock.current = null;
  }

  // Mobile browsers suspend watchPosition when the screen locks or the tab is
  // backgrounded; a wake lock keeps the screen on while capturing. It is best-effort
  // (unsupported or denied is non-fatal) and re-acquired when the page becomes visible.
  async function holdScreen() {
    try { wakeLock.current = (await navigator.wakeLock?.request('screen')) ?? null; }
    catch { wakeLock.current = null; }
  }

  useEffect(() => {
    function onVisible() { if (document.visibilityState === 'visible' && watchId.current !== null) void holdScreen(); }
    document.addEventListener('visibilitychange', onVisible);
    return () => document.removeEventListener('visibilitychange', onVisible);
  }, []);

  async function offer(point: Point) {
    lastPoint.current = point;
    if (!capture.current) return;
    try {
      const result = await capture.current.offer(point);
      if (result === 'sent') setSent(capture.current.committed);
    } catch (sendError) {
      if (tripOver(sendError)) {
        // The office ended this trip: stop the location watch and drop the unsent fix.
        stopWatch();
        capture.current = null;
        setSession(null);
        setError({ key: 'trip.officeEnded' });
        return;
      }
      setError(problem(sendError));
    }
  }

  async function start() {
    if (!selected) return;
    setError(null);
    setDone(false);
    setSent(0);
    try {
      const result = await startTrip(identity, selected);
      const active: Session = { tripId: selected, captureSession: result.captureSession };
      setSession(active);
      capture.current = new Capture(fix => recordFix(identity, active.tripId, active.captureSession, fix).then(() => undefined));
      if (!navigator.geolocation) {
        setError({ key: 'error.noGeo' });
        return;
      }
      void holdScreen();
      watchId.current = navigator.geolocation.watchPosition(
        position => void offer({
          latitude: position.coords.latitude,
          longitude: position.coords.longitude,
          capturedAt: Math.max(0, Math.round(position.timestamp)),
        }),
        positionError => setError(positionError.code === positionError.TIMEOUT
          ? { key: 'error.gpsTimeout' }
          : { key: 'error.location', vars: { message: positionError.message } }),
        { enableHighAccuracy: true, maximumAge: 0, timeout: 20000 },
      );
    } catch (startError) {
      setError(problem(startError));
    }
  }

  // The date the page last showed as today, so a trip that runs past midnight can still move on once it ends.
  const shownToday = useRef(schoolToday());
  function followToday() {
    if (sessionRef.current) return;
    const today = schoolToday();
    if (today === shownToday.current) return;
    setServiceDate(d => (d === shownToday.current ? today : d));
    shownToday.current = today;
  }
  useEffect(() => watchNewDay(followToday, schoolToday), []); // eslint-disable-line react-hooks/exhaustive-deps
  // A trip that ran past midnight: move on once it ends.
  useEffect(() => { if (!session) followToday(); }, [session]); // eslint-disable-line react-hooks/exhaustive-deps
  const onBus = useRef<string[]>([]);
  async function end() {
    if (!session || !capture.current) return;
    const still = stillOnBusText(onBus.current, lang);
    if (still && !window.confirm(`${still}\n\n${t('trip.endAnyway')}`)) return;
    stopWatch();
    try {
      // Drain any in-flight/latched fix so finalSequence matches the server's count/max.
      await capture.current.flush();
      await endTrip(identity, session.tripId, session.captureSession, capture.current.committed);
      setDone(true);
      setSession(null);
    } catch (endError) {
      setError(problem(endError));
    }
  }

  return (
    <main style={{ maxWidth: 560 }}>
      <header style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
        <h1>{t('app.title')}</h1>
        <label>{t('lang.label')}{' '}
          <select value={lang} onChange={e => setLang(e.target.value as Lang)}>
            {LANGS.map(l => <option key={l.code} value={l.code} lang={l.code}>{l.name}</option>)}
          </select>
        </label>
      </header>

      <SchoolPicker />
      {import.meta.env.DEV && (
        <section aria-label="Dev identity" style={{ background: '#f3f4f6', padding: 12, borderRadius: 8, marginBottom: 16 }}>
          <strong>Dev sign-in</strong> (crew){' '}
          <label>school <input value={identity.school} onChange={e => setIdentity({ ...identity, school: e.target.value })} /></label>{' '}
          <label>user <input value={identity.user} onChange={e => setIdentity({ ...identity, user: e.target.value })} /></label>{' '}
          <button type="button" onClick={loadTrips}>Reload</button>
        </section>
      )}

      <p role="alert">{show(t, error)}</p>

      <section aria-label={`${t('trip.label')}, ${t('date.label')}`} className="field-row">
        <label className="field">{t('trip.label')}{' '}
          <select value={selected} onChange={e => setSelected(e.target.value)} disabled={tripsLoading || !!session}>
            {tripsLoading && <option value="">{t('trips.loading')}</option>}
            {(trips ?? []).map(trip => <option key={trip.tripId} value={trip.tripId}>{t('trip.option', { id: trip.routeName ?? trip.tripId.slice(0, 8), status: t(`trip.${trip.status}`), n: trip.studentCount ?? trip.studentIds.length })}</option>)}
          </select>
        </label>{' '}
        <label className="field">{t('date.label')} <input type="date" value={serviceDate} onChange={e => setServiceDate(e.target.value)} disabled={!!session} /></label>
        {trips && trips.length === 0 && <p className="empty">{t('trips.noneOn', { date: serviceDate })}</p>}
      </section>

      <section aria-label={t('capture.sharing')} aria-live="polite">
        {!session && !done && (
          <button type="button" className="primary big" onClick={start} disabled={!selected || cancelled}>{t('trip.startShare')}</button>
        )}
        {!session && cancelled && <p role="status" style={{ color: '#991b1b', fontWeight: 600 }}>{t('trip.cancelledNote')}</p>}
        {session && <PanicBanner identity={identity} />}
        {session && <Sos identity={identity} tripId={session.tripId} at={() => lastPoint.current} />}
        {session && (
          <div className="hero fresh">
            <p style={{ margin: 0, fontSize: '1.15rem', fontWeight: 700, color: 'var(--ok)' }}>{t('capture.sharing')}</p>
            <p style={{ margin: '6px 0 0', color: '#6b7280' }}>{t('capture.sent', { n: sent })}</p>
            <p style={{ margin: '6px 0 0', color: '#92400e', fontSize: 14 }}>
              {t('capture.keepOn')}
            </p>
            <button type="button" className="danger big" onClick={end} style={{ marginTop: 12 }}>{t('trip.end')}</button>
          </div>
        )}
        {canDelay && !done && (session?.tripId ?? selected) && <DelayReport key={session?.tripId ?? selected} identity={identity} tripId={session?.tripId ?? selected} reported={chosen?.delay?.minutes ?? null} />}
        {!done && (session || chosen?.status === 'scheduled' || chosen?.status === 'active') && <IssueReport key={'issue-' + (session?.tripId ?? selected)} identity={identity} tripId={session?.tripId ?? selected} />}
        {session && <Boarding identity={identity} tripId={session.tripId} onBusRolls={rolls => { onBus.current = rolls; }} />}
        {done && <p style={{ fontWeight: 600, color: '#374151' }}>{t('trip.ended')}</p>}
      </section>
      <DutyCard identity={identity} state={duty} tripId={session?.tripId ?? selected} bus={chosen?.vehicleRegistration} />
    </main>
  );
}
