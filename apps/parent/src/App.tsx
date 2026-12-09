import { SchoolPicker, useActiveSchool } from './auth-gate.tsx';
import { useEffect, useState } from 'react';
import { getAlertPreferences, getSnapshot, listStudents, listTrips, setAlertPreferences, type Freshness, type Identity, type Snapshot, type Student } from './api.ts';
import { attendanceLine, CLIENT_STALE_MS, leadLabel, stopLine } from '../../../packages/api-client/src/present.ts';

// Same client-side guard as the stop line: if our own polling has stalled, do not claim Live.
function shownFreshness(snapshot: Snapshot, fetchedAt: number, now: number): Freshness {
  return snapshot.freshness === 'fresh' && now - fetchedAt > CLIENT_STALE_MS ? 'stale' : snapshot.freshness;
}

function StopLine({ text }: { text: string | null }) {
  return text ? <p style={{ margin: '6px 0 0', fontWeight: 600 }}>{text}</p> : null;
}

// How early the bus-near alert comes. Loads the saved value; saving is immediate.
function AlertLead({ identity }: { identity: Identity }) {
  const [prefs, setPrefs] = useState<{ leadMinutes: number; options: number[] } | null>(null);
  const [state, setState] = useState<'idle' | 'saving' | 'saved' | 'failed'>('idle');
  const [loadFailed, setLoadFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    let live = true;
    setLoadFailed(false);
    getAlertPreferences(identity).then(p => { if (live) setPrefs(p); }, () => { if (live) setLoadFailed(true); });
    return () => { live = false; };
  }, [identity.school, identity.user, attempt]); // eslint-disable-line react-hooks/exhaustive-deps
  if (loadFailed) {
    return (
      <p role="status" style={{ marginTop: 16, color: '#6b7280' }}>
        Alert timing is unavailable right now.{' '}
        <button type="button" onClick={() => setAttempt(n => n + 1)}>Retry</button>
      </p>
    );
  }
  if (!prefs) return null;
  async function choose(leadMinutes: number) {
    setState('saving');
    try {
      setPrefs(await setAlertPreferences(identity, leadMinutes));
      setState('saved');
    } catch {
      setState('failed');
    }
  }
  return (
    <section aria-label="Alert timing" style={{ marginTop: 16 }}>
      <label>Alert me{' '}
        <select value={prefs.leadMinutes} onChange={e => void choose(Number(e.target.value))} disabled={state === 'saving'}>
          {prefs.options.map(m => <option key={m} value={m}>{leadLabel(m)}</option>)}
        </select>{' '}before the bus reaches the stop
      </label>
      <span role="status" style={{ marginLeft: 8, color: state === 'failed' ? '#b91c1c' : '#6b7280' }}>
        {state === 'saved' ? 'Saved' : state === 'failed' ? 'Could not save, try again' : ''}
      </span>
    </section>
  );
}

const FRESHNESS: Record<Freshness, { label: string; color: string }> = {
  fresh: { label: 'Live', color: '#065f46' },
  stale: { label: 'Delayed — last heard a while ago', color: '#92400e' },
  unavailable: { label: 'Not reporting yet', color: '#6b7280' },
  completed: { label: 'Trip completed', color: '#374151' },
};

export function App() {
  // Dev identity (guardian). The hosted build replaces this with a Clerk session;
  // the bar is gated on import.meta.env.DEV so it never ships to production.
  // Production: the school comes from the signed-in user's memberships; the user id from the token.
  const activeSchool = useActiveSchool();
  const [identity, setIdentity] = useState<Identity>(activeSchool ? { school: activeSchool, user: '' } : { school: 'school-a', user: 'guardian-a1' });
  const [serviceDate, setServiceDate] = useState('2026-11-28');
  const [children, setChildren] = useState<Student[] | null>(null);
  const [selected, setSelected] = useState('');
  const [view, setView] = useState<{ snapshot: Snapshot; fetchedAt: number; tripId: string; studentId: string } | 'no-trip' | null>(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const [childrenLoading, setChildrenLoading] = useState(true);
  // Ticks while a trip is shown, so the ETA counts down and the client staleness guard applies.
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    if (!view || view === 'no-trip') return;
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [view]);
  // Refresh an active trip every 10 s; a failed refresh keeps the last answer, which then ages into
  // 'paused' through the client staleness guard instead of being shown as live.
  const activeTrip = view && view !== 'no-trip' && view.snapshot.status === 'active' ? view.tripId + '|' + view.studentId : null;
  useEffect(() => {
    if (!activeTrip) return;
    const [tripId, studentId] = activeTrip.split('|');
    let live = true;
    const timer = setInterval(() => {
      getSnapshot(identity, tripId, studentId).then(
        snapshot => { if (live) setView({ snapshot, fetchedAt: Date.now(), tripId, studentId }); },
        () => {},
      );
    }, 10_000);
    return () => { live = false; clearInterval(timer); };
  }, [activeTrip]); // eslint-disable-line react-hooks/exhaustive-deps

  async function loadChildren() {
    setError('');
    setView(null);
    setChildrenLoading(true);
    try {
      const students = await listStudents(identity);
      setChildren(students);
      setSelected(students[0]?.studentId ?? '');
    } catch (loadError) {
      setError(String(loadError instanceof Error ? loadError.message : loadError));
    } finally {
      setChildrenLoading(false);
    }
  }

  useEffect(() => { void loadChildren(); }, []); // eslint-disable-line react-hooks/exhaustive-deps

  async function viewTrip() {
    if (!selected) return;
    setLoading(true);
    setError('');
    setView(null);
    try {
      const trips = await listTrips(identity, serviceDate);
      const trip = trips.find(t => t.studentIds.includes(selected));
      if (!trip) { setView('no-trip'); return; }
      setView({ snapshot: await getSnapshot(identity, trip.tripId, selected), fetchedAt: Date.now(), tripId: trip.tripId, studentId: selected });
    } catch (viewError) {
      setError(String(viewError instanceof Error ? viewError.message : viewError));
    } finally {
      setLoading(false);
    }
  }

  return (
    <main style={{ fontFamily: 'system-ui, sans-serif', maxWidth: 560, margin: '0 auto', padding: 24 }}>
      <h1>Your child's bus</h1>

      <SchoolPicker />
      {import.meta.env.DEV && (
        <section aria-label="Dev identity" style={{ background: '#f3f4f6', padding: 12, borderRadius: 8, marginBottom: 16 }}>
          <strong>Dev sign-in</strong> (guardian) —{' '}
          <label>school <input value={identity.school} onChange={e => setIdentity({ ...identity, school: e.target.value })} /></label>{' '}
          <label>user <input value={identity.user} onChange={e => setIdentity({ ...identity, user: e.target.value })} /></label>{' '}
          <button type="button" onClick={loadChildren}>Reload</button>
        </section>
      )}

      <p role="alert" style={{ color: '#b91c1c', minHeight: '1.25em' }}>{error}</p>

      <section aria-label="Child and date">
        <label>Child{' '}
          <select value={selected} onChange={e => setSelected(e.target.value)} aria-label="Select child" disabled={childrenLoading}>
            {childrenLoading && <option value="">Loading children…</option>}
            {(children ?? []).map(child => <option key={child.studentId} value={child.studentId}>{child.studentId} (#{child.rosterNumber})</option>)}
          </select>
        </label>{' '}
        <label>Date <input type="date" value={serviceDate} onChange={e => setServiceDate(e.target.value)} /></label>{' '}
        <button type="button" onClick={viewTrip} disabled={loading || !selected}>{loading ? 'Loading…' : "View today's trip"}</button>
        {children && children.length === 0 && <p>No children are linked to this account.</p>}
      </section>

      <AlertLead identity={identity} />

      <section aria-label="Trip status" aria-live="polite" style={{ marginTop: 24 }}>
        {view === 'no-trip' && <p>No trip for your child on {serviceDate}.</p>}
        {view && view !== 'no-trip' && (
          <div style={{ border: '1px solid #e5e7eb', borderRadius: 10, padding: 16 }}>
            <p style={{ margin: 0, fontWeight: 600, color: FRESHNESS[shownFreshness(view.snapshot, view.fetchedAt, now)].color }}>
              {FRESHNESS[shownFreshness(view.snapshot, view.fetchedAt, now)].label}
            </p>
            <p style={{ margin: '6px 0 0', color: '#6b7280' }}>Trip is {view.snapshot.status}.</p>
            <StopLine text={attendanceLine(view.snapshot)} />
            <StopLine text={stopLine(view.snapshot, view.fetchedAt, Math.max(now, view.fetchedAt))} />
            {view.snapshot.latest && view.snapshot.freshness !== 'completed' && (
              <p style={{ margin: '6px 0 0', color: '#6b7280' }}>
                Last position received {Math.round(view.snapshot.latest.receiveAgeMs / 1000)}s ago.
              </p>
            )}
          </div>
        )}
      </section>
    </main>
  );
}
