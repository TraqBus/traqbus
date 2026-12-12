// Panic on this bus (ADR 0011): the trip's crew sees it, checks the bus and decides whether to
// escalate (transport in-charge or 112). Checked every 15 seconds while a trip is running. Read
// only: the school office acknowledges and closes incidents.
import { useEffect, useState } from 'react';
import { locale } from '../../../packages/i18n/src/index.ts';
import type { CrewIncident } from '../../../packages/api-client/src/index.ts';
import { crewIncidents, type Identity } from './api.ts';
import { useLang } from './lang.tsx';

export const PANIC_POLL_MS = 15_000;

export function PanicBanner({ identity }: { identity: Identity }) {
  const { t, lang } = useLang();
  const [incidents, setIncidents] = useState<CrewIncident[]>([]);

  useEffect(() => {
    let live = true;
    const check = async () => {
      // Offline or signed out: keep what we last knew; the next check retries.
      try { const list = await crewIncidents(identity); if (live) setIncidents(list); } catch { /* retried */ }
    };
    void check();
    const timer = setInterval(() => void check(), PANIC_POLL_MS);
    return () => { live = false; clearInterval(timer); };
  }, [identity]);

  if (!incidents.length) return null;
  const i = incidents[0];
  const time = new Date(i.openedAt).toLocaleTimeString(locale(lang), { hour: '2-digit', minute: '2-digit' });
  return (
    <div role="alert" aria-labelledby="crew-panic" style={{ border: '3px solid #b91c1c', background: '#fef2f2', borderRadius: 10, padding: 16, marginBottom: 16 }}>
      <h2 id="crew-panic" style={{ color: '#b91c1c', marginTop: 0 }}>{t('panic.title')}</h2>
      <p>{t('panic.body')}</p>
      <p>{t('panic.presses', { n: i.presses, time })}</p>
      <p>{i.acknowledgedAt ? t('panic.seen') : t('panic.notSeen')}</p>
      <a href="tel:112" style={{ display: 'inline-block', background: '#b91c1c', color: '#fff', padding: '10px 18px', borderRadius: 999, fontWeight: 700 }}>{t('panic.call112')}</a>
    </div>
  );
}
