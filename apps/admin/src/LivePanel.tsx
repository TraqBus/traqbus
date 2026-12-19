// Today's running buses (ADR 0018): what looks wrong, above the board, and the map below it.
import { useEffect, useState } from 'react';
import { ops, type Identity, type Live } from './api.ts';
import { BusMap } from './BusMap.tsx';
import { FileLinks } from './Files.tsx';
import { useLang } from './lang.tsx';
import { schoolClock } from './board-model.ts';

const POLL_MS = 10_000;
export type LiveState = { live: Live | null; failed: boolean; reload: () => void };

export function useLive(identity: Identity, on: boolean): LiveState {
  const [live, setLive] = useState<Live | null>(null);
  const [failed, setFailed] = useState(false);
  const [turn, setTurn] = useState(0);
  useEffect(() => { setLive(null); }, [identity]);
  useEffect(() => {
    if (!on) return;
    let current = true;
    const load = () => { if (!document.hidden) ops.getLive(identity).then(l => { if (current) { setLive(l); setFailed(false); } }, () => { if (current) setFailed(true); }); };
    load();
    const timer = setInterval(load, POLL_MS);
    document.addEventListener('visibilitychange', load);
    return () => { current = false; clearInterval(timer); document.removeEventListener('visibilitychange', load); };
  }, [identity, on, turn]);
  return { live, failed, reload: () => setTurn(n => n + 1) };
}

const bus = (x: { registration: string | null; routeName: string | null }) => [x.registration, x.routeName].filter(Boolean).join(', ') || '-';
const clock = (iso: string) => schoolClock(new Date(iso));

export function LiveAlerts({ identity, state: { live, reload } }: { identity: Identity; state: LiveState }) {
  const { t } = useLang();
  const [failed, setFailed] = useState(false);
  const faults = live?.onDuty.filter(d => d.faults?.length) ?? [];
  if (!live || live.alerts.length + live.issues.length + faults.length === 0) return null;
  const resolve = (id: string) => { setFailed(false); ops.resolveIssue(identity, id).then(reload, () => setFailed(true)); };
  return (
    <section aria-label={t('live.needs')} className="needs">
      <h2>{t('live.needs')}</h2>
      <ul className="rows">
        {live.issues.map(i => (
          <li key={i.id}><span className="badge delayed">{t(`issue.${i.category}`)}</span>
            <span className="row-main"><strong>{bus(i)}</strong> {i.note} <small>{t('live.reported', { who: i.reportedBy ?? '-', time: clock(i.createdAt) })}</small><FileLinks identity={identity} files={i.files} /></span>
            <button type="button" onClick={() => resolve(i.id)} aria-label={t('live.resolveLabel', { bus: bus(i) })}>{t('live.resolve')}</button></li>
        ))}
        {faults.map(d => (
          <li key={d.userId}><span className="badge delayed">{t('live.faults')}</span><span className="row-main">{t('live.faultsDetail', { name: d.name, list: d.faults!.map(f => t(`check.${f}`)).join(', ') })}</span></li>
        ))}
        {live.alerts.map(a => (
          <li key={a.id}><span className="badge warn">{t(`alert.${a.kind}`)}</span>
            <span className="row-main"><strong>{bus(a)}</strong> {t(`alert.${a.kind}.detail`, { n: a.value })} <small>{t('live.since', { time: clock(a.openedAt) })}</small></span></li>
        ))}
      </ul>
      {failed && <p role="alert">{t('error.offline')}</p>}
    </section>
  );
}

export function LiveMap({ state: { live, failed } }: { state: LiveState }) {
  const { t } = useLang();
  if (!live) return failed ? <section><p className="muted">{t('live.failed')}</p></section> : null;
  const placed = live.buses.filter(b => b.lat !== null && b.lng !== null);
  return (
    <section aria-label={t('live.title')}>
      <h2>{t('live.title')}</h2>
      {failed && <p className="stale-note">{t('live.failed')}</p>}
      {live.buses.length === 0 ? <p className="empty">{t('live.none')}</p> : (
        <div className="live-board">
          {placed.length > 0 && <BusMap label={t('live.title')} pins={placed.map(b => ({ id: b.tripId, lat: b.lat!, lng: b.lng!, label: b.registration ?? b.routeName ?? t('live.bus'), tone: b.fresh && !failed ? 'live' : 'old' }))} />}
          <ul className="rows">{live.buses.map(b => (
            <li key={b.tripId}><span className="row-main"><strong>{bus(b)}</strong> <small>{b.crewName}</small></span>
              <span className={'badge ' + (b.fresh && !failed ? 'ok' : 'warn')}>{b.ageMs === null ? t('live.noPosition') : b.fresh ? t('live.now') : t('live.ago', { n: Math.max(1, Math.round(b.ageMs / 60_000)) })}</span></li>
          ))}</ul>
        </div>
      )}
      {live.onDuty.length > 0 && <p className="muted">{t('live.onDuty', { names: live.onDuty.map(d => `${d.name} ${clock(d.at)}`).join(', ') })}</p>}
    </section>
  );
}
