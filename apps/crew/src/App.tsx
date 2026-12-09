import { SchoolPicker, useActiveSchool } from './auth-gate.tsx';
import { useEffect, useRef, useState } from 'react';
import { endTrip, listTrips, recordFix, startTrip, type Identity, type TripRow } from './api.ts';
import { Capture, type Point } from './capture.ts';
import { Boarding } from './Boarding.tsx';
import { stillOnBusText } from '../../../packages/api-client/src/boarding.ts';

type Session = { tripId: string; captureSession: string };

export function App() {
  // Dev identity (crew). The hosted build replaces this with a Clerk session; the bar
  // is gated on import.meta.env.DEV so it never ships to production.
  // Production: the school comes from the signed-in user's memberships; the user id from the token.
  const activeSchool = useActiveSchool();
  const [identity, setIdentity] = useState<Identity>(activeSchool ? { school: activeSchool, user: '' } : { school: 'school-a', user: 'crew-a1' });
  const [serviceDate, setServiceDate] = useState('2026-11-28');
  const [trips, setTrips] = useState<TripRow[] | null>(null);
  const [tripsLoading, setTripsLoading] = useState(true);
  const [selected, setSelected] = useState('');
  const [session, setSession] = useState<Session | null>(null);
  const [sent, setSent] = useState(0);
  const [done, setDone] = useState(false);
  const [error, setError] = useState('');

  const capture = useRef<Capture | null>(null);
  const watchId = useRef<number | null>(null);
  const wakeLock = useRef<WakeLockSentinel | null>(null);

  async function loadTrips() {
    setError('');
    setTripsLoading(true);
    try {
      const rows = await listTrips(identity, serviceDate);
      setTrips(rows);
      setSelected(rows[0]?.tripId ?? '');
    } catch (loadError) {
      setError(message(loadError));
    } finally {
      setTripsLoading(false);
    }
  }

  useEffect(() => { void loadTrips(); }, []); // eslint-disable-line react-hooks/exhaustive-deps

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
    if (!capture.current) return;
    try {
      const result = await capture.current.offer(point);
      if (result === 'sent') setSent(capture.current.committed);
    } catch (sendError) {
      setError(message(sendError));
    }
  }

  async function start() {
    if (!selected) return;
    setError('');
    setDone(false);
    setSent(0);
    try {
      const result = await startTrip(identity, selected);
      const active: Session = { tripId: selected, captureSession: result.captureSession };
      setSession(active);
      capture.current = new Capture(fix => recordFix(identity, active.tripId, active.captureSession, fix).then(() => undefined));
      if (!navigator.geolocation) {
        setError('This device has no location access. Fixes cannot be sent.');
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
          ? 'Still finding GPS. Make sure you have a clear view of the sky.'
          : `Location error: ${positionError.message}`),
        { enableHighAccuracy: true, maximumAge: 0, timeout: 20000 },
      );
    } catch (startError) {
      setError(message(startError));
    }
  }

  const onBus = useRef<string[]>([]);
  async function end() {
    if (!session || !capture.current) return;
    const still = stillOnBusText(onBus.current);
    if (still && !window.confirm(`${still}\n\nEnd the trip anyway?`)) return;
    stopWatch();
    try {
      // Drain any in-flight/latched fix so finalSequence matches the server's count/max.
      await capture.current.flush();
      await endTrip(identity, session.tripId, session.captureSession, capture.current.committed);
      setDone(true);
      setSession(null);
    } catch (endError) {
      setError(message(endError));
    }
  }

  return (
    <main style={{ fontFamily: 'system-ui, sans-serif', maxWidth: 560, margin: '0 auto', padding: 24 }}>
      <h1>Crew console</h1>

      <SchoolPicker />
      {import.meta.env.DEV && (
        <section aria-label="Dev identity" style={{ background: '#f3f4f6', padding: 12, borderRadius: 8, marginBottom: 16 }}>
          <strong>Dev sign-in</strong> (crew) —{' '}
          <label>school <input value={identity.school} onChange={e => setIdentity({ ...identity, school: e.target.value })} /></label>{' '}
          <label>user <input value={identity.user} onChange={e => setIdentity({ ...identity, user: e.target.value })} /></label>{' '}
          <button type="button" onClick={loadTrips}>Reload</button>
        </section>
      )}

      <p role="alert" style={{ color: '#b91c1c', minHeight: '1.25em' }}>{error}</p>

      <section aria-label="Trip and date">
        <label>Trip{' '}
          <select value={selected} onChange={e => setSelected(e.target.value)} aria-label="Select trip" disabled={tripsLoading || !!session}>
            {tripsLoading && <option value="">Loading trips…</option>}
            {(trips ?? []).map(trip => <option key={trip.tripId} value={trip.tripId}>{trip.tripId} ({trip.status}, {trip.studentIds.length} students)</option>)}
          </select>
        </label>{' '}
        <label>Date <input type="date" value={serviceDate} onChange={e => setServiceDate(e.target.value)} disabled={!!session} /></label>
        {trips && trips.length === 0 && <p>No trips assigned to you on {serviceDate}.</p>}
      </section>

      <section aria-label="Capture" aria-live="polite" style={{ marginTop: 24 }}>
        {!session && !done && (
          <button type="button" onClick={start} disabled={!selected}>Start trip and share location</button>
        )}
        {session && (
          <div style={{ border: '1px solid #e5e7eb', borderRadius: 10, padding: 16 }}>
            <p style={{ margin: 0, fontWeight: 600, color: '#065f46' }}>Sharing location</p>
            <p style={{ margin: '6px 0 0', color: '#6b7280' }}>{sent} location{sent === 1 ? '' : 's'} sent.</p>
            <p style={{ margin: '6px 0 0', color: '#92400e', fontSize: 14 }}>
              Keep this screen on and the app open. Location stops if the phone locks or the app is backgrounded.
            </p>
            <button type="button" onClick={end} style={{ marginTop: 12 }}>End trip</button>
          </div>
        )}
        {session && <Boarding identity={identity} tripId={session.tripId} onBusRolls={rolls => { onBus.current = rolls; }} />}
        {done && <p style={{ fontWeight: 600, color: '#374151' }}>Trip ended. Thank you.</p>}
      </section>
    </main>
  );
}

function message(error: unknown): string {
  return String(error instanceof Error ? error.message : error);
}
