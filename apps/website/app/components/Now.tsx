'use client';
import { useEffect, useRef, useState, type CSSProperties } from 'react';
import type { Content } from '../content';
import { Sky } from './Sky';

// The street is 72 units long. Where the bus stands at each moment, and where the labels go, use
// the same numbers as art/scenes.mjs.
const AT = [12, 21, 30, 63.5];
const LABELS = [4.5, 30, 47, 64.5];
const HOLD_MS = 4200;

// The first screen is the bus status as one sentence, above the street it is talking about. It
// plays the morning once and rests on the last moment; picking a time stops it. All sentences
// share one grid cell, so the tallest sets the height and nothing below moves.
export function Now({ hero, action }: { hero: Content['hero']; action: React.ReactNode }) {
  const [{ i, back }, setAt] = useState({ i: 0, back: false });
  const [playing, setPlaying] = useState(false);
  const [picked, setPicked] = useState(false);
  const [visible, setVisible] = useState(true);
  const root = useRef<HTMLElement>(null);
  const last = hero.moments.length - 1;
  const go = (to: number) => setAt(at => ({ i: to, back: to < at.i })); // a bus does not reverse: going back cuts

  useEffect(() => {
    if (!window.matchMedia('(prefers-reduced-motion: reduce)').matches) setPlaying(true);
    const io = new IntersectionObserver(([e]) => setVisible(e.isIntersecting), { threshold: 0.4 });
    io.observe(root.current!);
    return () => io.disconnect();
  }, []);
  useEffect(() => {
    if (!playing || !visible) return;
    const t = setTimeout(() => { go(i + 1); if (i + 1 >= last) setPlaying(false); }, HOLD_MS);
    return () => clearTimeout(t);
  }, [playing, visible, i, last]);

  const m = hero.moments[i];
  return (
    <section className="now" data-tone={m.tone} aria-labelledby="h1" ref={root}>
      <Sky />
      <div className="wrap now-in">
        <div className="now-head">
          <h1 id="h1" className="kicker">{hero.h1}</h1>
          <p className="now-say" data-drift>
            {hero.moments.map((x, k) => <span key={x.time} className={k === i ? 'on' : undefined}>{x.say}</span>)}
          </p>
          <p className="now-lede">{hero.lede}</p>
          <div className="now-act">{action}</div>
        </div>
        <aside className="now-card" data-drift="-30">
          <div className="card-top"><b>Bus 7</b><span className="now-fact"><i className="dot" aria-hidden="true" /><strong>{m.label}</strong> {m.age}</span></div>
          <div className="route" role="group" aria-label={hero.pick}>
            {hero.moments.map((x, k) => (
              <button key={x.time} type="button" aria-pressed={k === i} data-done={k < i || undefined} onClick={() => { go(k); setPlaying(false); setPicked(true); }}>{x.time}</button>
            ))}
          </div>
          <div className="card-foot"><span className="meta">{hero.example}</span><button type="button" className="link" onClick={() => { if (!playing && i === last) go(0); setPicked(false); setPlaying(!playing); }}>{playing ? hero.pause : hero.play}</button></div>
        </aside>
      </div>
      <div className={back ? 'street cut' : 'street'} style={{ '--x': AT[i] } as CSSProperties} aria-hidden="true">
        <div className="street-world">
          <img src="/art/street-back.webp" width={4608} height={538} alt="" fetchPriority="high" />
          <div className="street-bus"><img key={i} src={i === last ? '/art/bus-empty.webp' : '/art/bus.webp'} width={1100} height={500} alt="" fetchPriority="high" /></div>
          <img src="/art/street-front.webp" width={4608} height={538} alt="" />
          {LABELS.map((x, k) => <b key={x} style={{ '--at': x } as CSSProperties}>{hero.stops[k]}</b>)}
        </div>
      </div>
      {/* Speaks only for a time the reader picked, so autoplay is not read aloud. */}
      <p className="sr-only" aria-live="polite">{picked ? `${m.time}. ${m.say}. ${m.label}, ${m.age}` : ''}</p>
    </section>
  );
}
