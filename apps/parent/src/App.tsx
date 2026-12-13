import { SchoolPicker, useActiveSchool, useReloadSchools } from './auth-gate.tsx';
import { ClaimForm } from './claim.tsx';
import { useEffect, useRef, useState } from 'react';
import { getAlertPreferences, getSnapshot, listStudents, listTrips, setAlertPreferences, setLanguage, type Freshness, type Identity, type Snapshot, type Student } from './api.ts';
import { attendanceLine, CLIENT_STALE_MS, errorMsg, exceptionLines, languageAction, leadLabel, stopLine } from '../../../packages/api-client/src/present.ts';
import { LANGS, translator, type Key, type Lang, type Msg, type T } from '../../../packages/i18n/src/index.ts';
import { useLang } from './lang.tsx';

// Same client-side guard as the stop line: if our own polling has stalled, do not claim Live.
function shownFreshness(snapshot: Snapshot, fetchedAt: number, now: number): Freshness {
  return snapshot.freshness === 'fresh' && now - fetchedAt > CLIENT_STALE_MS ? 'stale' : snapshot.freshness;
}

function StopLine({ text }: { text: string | null }) {
  return text ? <p style={{ margin: '6px 0 0', fontWeight: 600 }}>{text}</p> : null;
}

// How early the bus-near alert comes. Loads the saved value; saving is immediate.
function AlertLead({ identity, t, lang, onLanguage }: { identity: Identity; t: T; lang: Lang; onLanguage: (server: Lang | null) => void }) {
  const [prefs, setPrefs] = useState<{ leadMinutes: number; options: number[] } | null>(null);
  const [state, setState] = useState<'idle' | 'saving' | 'saved' | 'failed'>('idle');
  const [loadFailed, setLoadFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    let live = true;
    setLoadFailed(false);
    getAlertPreferences(identity).then(p => { if (live) { setPrefs(p); onLanguage(p.language); } }, () => { if (live) setLoadFailed(true); });
    return () => { live = false; };
  }, [identity.school, identity.user, attempt]); // eslint-disable-line react-hooks/exhaustive-deps
  if (loadFailed) {
    return (
      <p role="status" style={{ marginTop: 16, color: '#6b7280' }}>
        {t('alert.unavailable')}{' '}
        <button type="button" onClick={() => setAttempt(n => n + 1)}>{t('action.retry')}</button>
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
    <section aria-label={t('alert.prompt')} style={{ marginTop: 16 }}>
      <label>{t('alert.prompt')}{' '}
        <select value={prefs.leadMinutes} onChange={e => void choose(Number(e.target.value))} disabled={state === 'saving'}>
          {prefs.options.map(m => <option key={m} value={m}>{leadLabel(m, lang)}</option>)}
        </select>
      </label>
      <span role="status" style={{ marginLeft: 8, color: state === 'failed' ? '#b91c1c' : '#6b7280' }}>
        {state === 'saved' ? t('status.saved') : state === 'failed' ? t('status.couldNotSave') : ''}
      </span>
    </section>
  );
}

const FRESHNESS: Record<Freshness, { label: Key; color: string }> = {
  fresh: { label: 'fresh.fresh', color: '#065f46' },
  stale: { label: 'fresh.stale', color: '#92400e' },
  unavailable: { label: 'fresh.unavailable', color: '#6b7280' },
  completed: { label: 'fresh.completed', color: '#374151' },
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
  const [error, setError] = useState<Msg | null>(null);
  const [loading, setLoading] = useState(false);
  const [childrenLoading, setChildrenLoading] = useState(true);
  // Ticks while a trip is shown, so the ETA counts down and the client staleness guard applies.
  const [now, setNow] = useState(Date.now());
  const { lang, t, chosen, unsyncedFor, setLang, adopt, synced } = useLang();
  const account = `${identity.school}/${identity.user}`;
  const unsynced = unsyncedFor === account;
  // Asked once, in both languages, when the parent has never chosen (#117).
  const [askLang, setAskLang] = useState(false);
  const latest = useRef({ lang, chosen, unsynced });
  latest.current = { lang, chosen, unsynced };
  // Saved locally either way; a failed save stays marked and is sent again on the next load.
  const upload = (l: Lang) => void setLanguage(identity, l).then(() => synced(l), () => {});
  function chooseLang(next: Lang) {
    setLang(next, account);
    setAskLang(false);
    upload(next);
  }
  function onServerLanguage(server: Lang | null) {
    const { lang: here, chosen: chosenHere, unsynced: pending } = latest.current;
    const action = languageAction(server, chosenHere, pending);
    if (action === 'adopt' && server) adopt(server);
    else if (action === 'upload') upload(here);
    else if (action === 'ask') setAskLang(true);
  }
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

  const reloadSchools = useReloadSchools();
  async function loadChildren() {
    setError(null);
    setView(null);
    setChildrenLoading(true);
    try {
      const students = await listStudents(identity);
      setChildren(students);
      setSelected(students[0]?.studentId ?? '');
    } catch (loadError) {
      setError(errorMsg(loadError));
    } finally {
      setChildrenLoading(false);
    }
  }

  useEffect(() => { void loadChildren(); }, []); // eslint-disable-line react-hooks/exhaustive-deps

  async function viewTrip() {
    if (!selected) return;
    setLoading(true);
    setError(null);
    setView(null);
    try {
      const trips = await listTrips(identity, serviceDate);
      const trip = trips.find(t => t.studentIds.includes(selected));
      if (!trip) { setView('no-trip'); return; }
      setView({ snapshot: await getSnapshot(identity, trip.tripId, selected), fetchedAt: Date.now(), tripId: trip.tripId, studentId: selected });
    } catch (viewError) {
      setError(errorMsg(viewError));
    } finally {
      setLoading(false);
    }
  }

  return (
    <main style={{ fontFamily: 'system-ui, sans-serif', maxWidth: 560, margin: '0 auto', padding: 24 }}>
      <header style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
        <h1 style={{ margin: '0.67em 0' }}>{t('app.title')}</h1>
        <label>{t('lang.label')}{' '}
          <select value={lang} onChange={e => chooseLang(e.target.value as Lang)}>
            {LANGS.map(l => <option key={l.code} value={l.code} lang={l.code}>{l.name}</option>)}
          </select>
        </label>
      </header>

      <SchoolPicker />
      {import.meta.env.DEV && (
        <section aria-label="Dev identity" style={{ background: '#f3f4f6', padding: 12, borderRadius: 8, marginBottom: 16 }}>
          <strong>Dev sign-in</strong> (guardian) —{' '}
          <label>school <input value={identity.school} onChange={e => setIdentity({ ...identity, school: e.target.value })} /></label>{' '}
          <label>user <input value={identity.user} onChange={e => setIdentity({ ...identity, user: e.target.value })} /></label>{' '}
          <button type="button" onClick={loadChildren}>Reload</button>
        </section>
      )}

      <p role="alert" style={{ color: '#b91c1c', minHeight: '1.25em' }}>{error ? t(error.key, error.vars) : ''}</p>

      <section aria-label={t('child.choose')}>
        <label>{t('child.label')}{' '}
          <select value={selected} onChange={e => setSelected(e.target.value)} disabled={childrenLoading}>
            {childrenLoading && <option value="">{t('children.loading')}</option>}
            {(children ?? []).map(child => <option key={child.studentId} value={child.studentId}>{child.studentId} (#{child.rosterNumber})</option>)}
          </select>
        </label>{' '}
        <label>{t('date.label')} <input type="date" value={serviceDate} onChange={e => setServiceDate(e.target.value)} /></label>{' '}
        <button type="button" onClick={viewTrip} disabled={loading || !selected}>{loading ? t('status.loading') : t('trip.view')}</button>
        {children && children.length === 0 && <p>{t('children.none')}</p>}
      </section>

      {/* A second child is a second slip from the school office (one code per child). */}
      <details style={{ margin: '12px 0' }}>
        <summary>{t('claim.add')}</summary>
        <ClaimForm title={false} doneText={t('claim.added')} onClaimed={result => {
          // A child at another school: load the schools again and open that one.
          if (reloadSchools && result.schoolId !== identity.school) reloadSchools(result.schoolId);
          else void loadChildren();
        }} />
      </details>

      {askLang && (
        <section role="group" style={{ background: '#eef2ff', padding: 12, borderRadius: 8, margin: '12px 0' }}>
          {LANGS.map(l => <p key={l.code} lang={l.code} style={{ margin: '0 0 6px' }}>{translator(l.code)('lang.ask')}</p>)}
          {LANGS.map(l => <button key={l.code} type="button" lang={l.code} onClick={() => chooseLang(l.code)} style={{ marginRight: 8, padding: '8px 16px', fontSize: 16 }}>{l.name}</button>)}
        </section>
      )}
      <AlertLead identity={identity} t={t} lang={lang} onLanguage={onServerLanguage} />

      <section aria-label={t('trip.statusRegion')} aria-live="polite" style={{ marginTop: 24 }}>
        {view === 'no-trip' && <p>{t('trip.noneOn', { date: serviceDate })}</p>}
        {view && view !== 'no-trip' && (
          <div style={{ border: '1px solid #e5e7eb', borderRadius: 10, padding: 16 }}>
            <Exception lines={exceptionLines(view.snapshot, lang)} cancelled={view.snapshot.status === 'cancelled'} />
            {view.snapshot.status !== 'cancelled' && <>
              <p style={{ margin: 0, fontWeight: 600, color: FRESHNESS[shownFreshness(view.snapshot, view.fetchedAt, now)].color }}>
                {t(FRESHNESS[shownFreshness(view.snapshot, view.fetchedAt, now)].label)}
              </p>
              <p style={{ margin: '6px 0 0', color: '#6b7280' }}>{t(`trip.${view.snapshot.status}`)}</p>
            </>}
            <StopLine text={attendanceLine(view.snapshot, lang)} />
            <StopLine text={stopLine(view.snapshot, view.fetchedAt, Math.max(now, view.fetchedAt), lang)} />
            {view.snapshot.latest && view.snapshot.freshness !== 'completed' && (
              <p style={{ margin: '6px 0 0', color: '#6b7280' }}>
                {t('trip.lastPosition', { n: Math.round(view.snapshot.latest.receiveAgeMs / 1000) })}
              </p>
            )}
          </div>
        )}
      </section>
    </main>
  );
}

// A cancelled trip, or one running late (ADR 0015), above the live status.
function Exception({ lines, cancelled }: { lines: { title: string; detail: string } | null; cancelled: boolean }) {
  if (!lines) return null;
  return (
    <div style={{ background: cancelled ? '#fee2e2' : '#fef3c7', color: cancelled ? '#991b1b' : '#92400e', borderRadius: 8, padding: '8px 12px', marginBottom: 8 }}>
      <p style={{ margin: 0, fontWeight: 700 }}>{lines.title}</p>
      <p style={{ margin: '4px 0 0' }}>{lines.detail}</p>
    </div>
  );
}
