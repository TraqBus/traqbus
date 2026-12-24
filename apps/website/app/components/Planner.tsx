'use client';
import { useState, type CSSProperties } from 'react';
import type { Content } from '../content';

// The parent's alert setting, as a small calculator: the same choices the parent app offers
// (lead time and language), on an example route. Lead options match LEAD_OPTIONS_MIN in the API.
const LEADS = [5, 10, 15, 20, 30];
const fill = (s: string, v: Record<string, string>) => s.replace(/\{(\w+)\}/g, (_, k) => v[k] ?? '');
export const minus = (at: string, m: number) => { const [h, mm] = at.split(':').map(Number); const t = h * 60 + mm - m; return `${Math.floor(t / 60)}:${String(t % 60).padStart(2, '0')}`; };

export function Planner({ p, lang: start }: { p: Content['planner']; lang: 'en' | 'hi' }) {
  const [stop, setStop] = useState(0);
  const [lead, setLead] = useState(10);
  const [lang, setLang] = useState(start);
  const s = p.stops[stop], time = minus(s.at, lead);
  return (
    <div className="planner">
      <div className="planner-ctl">
        <Seg label={p.stop} items={p.stops.map(x => x.name)} on={stop} pick={setStop} />
        <Seg label={p.lead} items={LEADS.map(m => `${m} ${p.min}`)} on={LEADS.indexOf(lead)} pick={i => setLead(LEADS[i])} />
        <Seg label={p.lang} items={['English', 'हिन्दी']} on={lang === 'en' ? 0 : 1} pick={i => setLang(i ? 'hi' : 'en')} />
        <p className="meta">{p.example}</p>
      </div>
      <div className="planner-right" aria-live="polite">
      <div className="planner-out">
        <div className="lock">
          <p className="lock-time" key={time}>{time}</p>
          <p className="push" lang={lang} key={`${lang}${stop}${lead}`}><small><svg className="mark" viewBox="0 0 20 20" aria-hidden="true"><path d="M0 10h20" /><circle cx="10" cy="10" r="5.5" /></svg>Traqbus<span>{time}</span></small>{fill(p.push[lang], { m: String(lead), stop: s.name })}</p>
        </div>
      </div>
        <p className="planner-say">{fill(p.reaches, { stop: s.name, at: s.at })} {fill(p.gets, { time })}</p>
      </div>
    </div>
  );
}

function Seg({ label, items, on, pick }: { label: string; items: string[]; on: number; pick: (i: number) => void }) {
  return (
    <div className="seg" role="group" aria-label={label}>
      <span className="seg-label">{label}</span>
      <div className="seg-row" style={{ '--i': on, '--n': items.length } as CSSProperties}>{items.map((x, i) => <button key={x} type="button" aria-pressed={i === on} onClick={() => pick(i)}>{x}</button>)}</div>
    </div>
  );
}
