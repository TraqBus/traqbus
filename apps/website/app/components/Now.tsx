'use client';
import { useEffect, useRef, useState } from 'react';
import type { Content } from '../content';

// Where the bus is on the line at each moment, and where the stops are, in percent. The second
// moment is the flyover: the bus is drawn where it was last seen, not where it may be now.
const AT = [22, 62, 81, 100];
const STOPS = [0, 40, 62, 100];
const HOLD_MS = 4500;

// The first screen is the bus status, as one sentence. It plays the morning once and rests on the
// last moment; picking a time stops it. All four sentences share one grid cell, so the tallest
// sets the height and nothing below moves.
export function Now({ hero, action }: { hero: Content['hero']; action: React.ReactNode }) {
  const [i, setI] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [picked, setPicked] = useState(false);
  const [visible, setVisible] = useState(true);
  const root = useRef<HTMLElement>(null);
  const last = hero.moments.length - 1;

  useEffect(() => {
    if (!window.matchMedia('(prefers-reduced-motion: reduce)').matches) setPlaying(true);
    const io = new IntersectionObserver(([e]) => setVisible(e.isIntersecting), { threshold: 0.4 });
    io.observe(root.current!);
    return () => io.disconnect();
  }, []);
  useEffect(() => {
    if (!playing || !visible) return;
    const t = setTimeout(() => { setI(i + 1); if (i + 1 >= last) setPlaying(false); }, HOLD_MS);
    return () => clearTimeout(t);
  }, [playing, visible, i, last]);

  const m = hero.moments[i];
  return (
    <section className="now" data-tone={m.tone} aria-labelledby="h1" ref={root}>
      <p className="now-say">
        {hero.moments.map((x, k) => <span key={x.time} className={k === i ? 'on' : undefined}>{x.say}</span>)}
      </p>
      <p className="now-fact"><strong>{m.label}</strong>, {m.age}</p>
      <div className="line" role="group" aria-label={hero.pick}>
        <div className="line-track" aria-hidden="true">
          <span className="line-done" style={{ width: `${AT[i]}%` }} />
          {STOPS.map((x, k) => <span key={x} className="line-stop" style={{ left: `${x}%` }}><b>{hero.stops[k]}</b></span>)}
          <span className="line-bus" style={{ left: `${AT[i]}%` }} />
        </div>
        {hero.moments.map((x, k) => (
          <button key={x.time} type="button" style={{ left: `${AT[k]}%` }} aria-pressed={k === i} onClick={() => { setI(k); setPlaying(false); setPicked(true); }}>{x.time}</button>
        ))}
      </div>
      <div className="now-foot">
        <div>
          <h1 id="h1">{hero.h1}</h1>
          <p>{hero.lede}</p>
        </div>
        <div className="now-act">
          <div className="now-links">{action}<a className="link" href="#story">{hero.secondary}</a></div>
          <p className="now-note">{hero.example}{' '}
            <button type="button" className="link" onClick={() => { if (!playing && i === last) setI(0); setPicked(false); setPlaying(!playing); }}>{playing ? hero.pause : hero.play}</button></p>
        </div>
      </div>
      {/* Speaks only for a time the reader picked, so autoplay is not read aloud. */}
      <p className="sr-only" aria-live="polite">{picked ? `${m.time}. ${m.say}. ${m.label}, ${m.age}` : ''}</p>
    </section>
  );
}
