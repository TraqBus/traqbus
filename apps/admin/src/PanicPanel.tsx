// Panic alerts (ADR 0011). Shown above everything else while an incident is open, checked every
// 10 seconds, with the tab title changed so a dispatcher on another tab sees it. A dispatcher
// acknowledges, then closes it as a real emergency, a mistake or a test. The crew decides whether
// to escalate; Traqbus is not an emergency service, and the panel says so.
// This is not a push: it reaches a dispatcher only while the school office app is open. While an
// open incident is unacknowledged, an alarm tone repeats. Browsers block sound until the page is
// clicked (a reload with a saved session is not a click), so a blocked alarm says so, with a
// button that turns it on: a muted alarm must never look armed.
import { useCallback, useEffect, useRef, useState } from 'react';
import { locale } from '../../../packages/i18n/src/index.ts';
import { acknowledgeIncident, listIncidents, resolveIncident, type DelayedPanic, type Identity, type Incident, type Resolution } from './api.ts';
import { useLang } from './lang.tsx';
import { errorMsg, msg, show, type Msg } from './messages.ts';

export const POLL_MS = 10_000;
const RESOLUTIONS: Resolution[] = ['genuine', 'accidental', 'test'];
export const ALARM_EVERY_MS = 1500;
const osm = (lat: number, lon: number) => `https://www.openstreetmap.org/?mlat=${lat}&mlon=${lon}#map=17/${lat}/${lon}`;

// A short two-tone beep through Web Audio (no sound file to load or block).
function beep(ctx: AudioContext) {
  for (const [freq, start] of [[880, 0], [660, 0.25]] as const) {
    const osc = ctx.createOscillator(), gain = ctx.createGain();
    osc.frequency.value = freq;
    gain.gain.value = 0.2;
    osc.connect(gain).connect(ctx.destination);
    osc.start(ctx.currentTime + start);
    osc.stop(ctx.currentTime + start + 0.2);
  }
}

export function PanicPanel({ identity }: { identity: Identity }) {
  const { t, lang } = useLang();
  const [incidents, setIncidents] = useState<Incident[]>([]);
  const [delayed, setDelayed] = useState<DelayedPanic[]>([]);
  const [error, setError] = useState<Msg | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  // Silenced here only: stops the sound without acknowledging, so the crew are not told (option b).
  const [silenced, setSilenced] = useState<Set<string>>(new Set());
  const [choice, setChoice] = useState<Record<string, { resolution: Resolution | ''; note: string }>>({});
  const live = useRef(true);
  const audio = useRef<AudioContext | null>(null);
  const [soundBlocked, setSoundBlocked] = useState(false);

  // One audio context for the page's life, created now so a blocked one is shown before any alert.
  useEffect(() => {
    const Ctx = globalThis.AudioContext;
    if (!Ctx) return;
    const ctx = new Ctx();
    audio.current = ctx;
    const check = () => setSoundBlocked(ctx.state !== 'running');
    ctx.onstatechange = check;
    void ctx.resume().catch(() => {}).finally(check);
    return () => { ctx.onstatechange = null; audio.current = null; void ctx.close().catch(() => {}); };
  }, []);

  const time = (iso: string | number) => new Date(iso).toLocaleTimeString(locale(lang), { hour: '2-digit', minute: '2-digit' });
  const who = (user: string | null) => (user === identity.user ? t('panic.you') : user ?? '');

  const load = useCallback(async () => {
    try {
      const result = await listIncidents(identity);
      if (!live.current) return;
      setIncidents(result.incidents);
      setDelayed(result.delayed);
      setError(null);
    } catch {
      if (live.current) setError(msg('panic.loadFailed'));
    }
  }, [identity]);

  useEffect(() => {
    live.current = true;
    void load();
    const timer = setInterval(() => void load(), POLL_MS);
    return () => { live.current = false; clearInterval(timer); };
  }, [load]);

  const open = incidents.filter(i => !i.resolvedAt);
  const closed = incidents.filter(i => i.resolvedAt);

  // The alarm repeats until every open incident is acknowledged.
  const ringing = open.some(i => !i.acknowledgedAt && !silenced.has(i.id));
  useEffect(() => {
    const ctx = audio.current;
    if (!ringing || !ctx) return;
    const ring = () => { void ctx.resume().catch(() => {}); try { beep(ctx); } catch { /* audio unavailable */ } };
    ring();
    const timer = setInterval(ring, ALARM_EVERY_MS);
    return () => clearInterval(timer);
  }, [ringing]);

  // The tab title names the bus while anything is open, and is restored after.
  useEffect(() => {
    if (!open.length) return;
    const before = document.title;
    document.title = t('panic.tab', { bus: open[0].registration });
    return () => { document.title = before; };
  }, [open.length, open[0]?.registration, t]);

  async function act(id: string, run: () => Promise<Incident>) {
    setBusy(id);
    setError(null);
    try {
      const updated = await run();
      setIncidents(list => list.map(i => (i.id === id ? updated : i)));
    } catch (e) {
      setError(errorMsg(e));
      void load();
    } finally {
      setBusy(null);
    }
  }

  if (!open.length && !closed.length && !delayed.length && !error && !soundBlocked) return null;
  return (
    <section aria-label={t('panic.region')} style={{ marginBottom: 24 }}>
      {soundBlocked && (
        <p style={{ background: '#fffbeb', border: '1px solid #f59e0b', borderRadius: 8, padding: 8 }}>
          <strong>{t('panic.soundOff')}</strong>{' '}
          <button type="button" onClick={() => void audio.current?.resume().catch(() => {})}>{t('panic.soundOn')}</button>
        </p>
      )}
      {error && <p role="status" style={{ color: '#92400e' }}>{show(t, error)}</p>}
      {open.map(i => {
        const c = choice[i.id] ?? { resolution: '', note: '' };
        return (
          <div key={i.id} role="alert" aria-labelledby={`panic-${i.id}`} style={{ border: '3px solid #b91c1c', background: '#fef2f2', borderRadius: 8, padding: 16, marginBottom: 12 }}>
            <h2 id={`panic-${i.id}`} style={{ color: '#b91c1c', marginTop: 0 }}>{t('panic.title', { bus: i.registration })}</h2>
            <p>{t('panic.when', { time: time(i.openedAt), n: i.presses, last: time(i.lastPressAt) })}</p>
            <p><strong>{i.tripId ? t('panic.trip') : t('panic.noTrip')}</strong></p>
            {(i.lastLatitude ?? i.latitude) !== null && (i.lastLongitude ?? i.longitude) !== null && (
              <p>
                <a href={osm(i.lastLatitude ?? i.latitude!, i.lastLongitude ?? i.longitude!)} target="_blank" rel="noreferrer">
                  {t('panic.where')}
                </a>
              </p>
            )}
            <p><strong>{t('panic.call112')}</strong></p>
            {i.acknowledgedAt
              ? <p>{t('panic.acknowledged', { who: who(i.acknowledgedBy), time: time(i.acknowledgedAt) })}{i.tripId ? ` ${t('panic.crewAlerted')}` : ''}</p>
              : <p>
                  <button type="button" disabled={busy === i.id} onClick={() => void act(i.id, () => acknowledgeIncident(identity, i.id))}>{t('panic.acknowledge')}</button>
                  {i.tripId ? <> {t('panic.ackAlertsCrew')}</> : null}{' '}
                  {silenced.has(i.id)
                    ? <em>{t('panic.silenced')}</em>
                    : <button type="button" onClick={() => setSilenced(new Set(silenced).add(i.id))}>{t('panic.silence')}</button>}
                </p>}
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'end', marginTop: 12 }}>
              <label>{t('panic.closeAs')}{' '}
                <select value={c.resolution} onChange={e => setChoice({ ...choice, [i.id]: { ...c, resolution: e.target.value as Resolution } })}>
                  <option value="">{t('panic.choose')}</option>
                  {RESOLUTIONS.map(r => <option key={r} value={r}>{t(`panic.res.${r}`)}</option>)}
                </select>
              </label>
              <label>{t('panic.note')}{' '}
                <input value={c.note} maxLength={500} onChange={e => setChoice({ ...choice, [i.id]: { ...c, note: e.target.value } })} />
              </label>
              <button type="button" disabled={!c.resolution || busy === i.id}
                onClick={() => c.resolution && void act(i.id, () => resolveIncident(identity, i.id, c.resolution as Resolution, c.note.trim() || undefined))}>
                {t('panic.close')}
              </button>
            </div>
          </div>
        );
      })}
      {delayed.length > 0 && (
        <div style={{ border: '1px solid #f59e0b', borderRadius: 8, padding: 12, marginBottom: 12 }}>
          <p style={{ marginTop: 0 }}><strong>{t('panic.delayedTitle')}</strong></p>
          <ul>{delayed.map(d => (
            <li key={`${d.vehicleId}-${d.receivedAt}`}>{t('panic.delayedLine', {
              bus: d.registration, time: d.capturedAt === null ? t('panic.unknownTime') : time(d.capturedAt), received: time(d.receivedAt) })}</li>
          ))}</ul>
        </div>
      )}
      {closed.length > 0 && (
        <details>
          <summary>{t('panic.recent')}</summary>
          <ul>{closed.map(i => (
            <li key={i.id}>
              {t('panic.closedLine', { bus: i.registration, time: time(i.openedAt), resolution: t(`panic.res.${i.resolution!}`), who: who(i.resolvedBy) })}
              {i.note ? ` ${i.note}` : ''}
            </li>
          ))}</ul>
        </details>
      )}
    </section>
  );
}
