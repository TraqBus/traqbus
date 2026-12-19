'use client';
import { useEffect, useRef, useState } from 'react';
import type { Content } from '../content';
import { Pin, Postmark, RegLabel, Stamp } from './Postal';

// Route of the example bus inside the letter, in the trip figure's own units.
const ROUTE = 'M 70 400 C 150 400 170 300 280 300 S 420 250 470 205 S 610 120 720 110';
const STOPS = [0, 0.36, 0.62, 1];
const GAP = [0.5, 0.78]; // the dead zone, as a share of the route length
// Stop label offsets, each set clear of the line: above Depot, below Park Gate, right of the
// Flyover (the route leaves it up and to the right), below School.
const LABEL: [number, number, 'middle' | 'start'][] = [[0, -24, 'middle'], [0, 38, 'middle'], [20, 30, 'start'], [0, 40, 'middle']];

// First viewport: an opened inland letter. The address panel is visible at once; the inner panel
// unfolds (three.js on large screens, CSS elsewhere), then the example bus runs its morning and
// the card is postmarked Live, Signal delayed, Trip completed. It plays twice, then rests on Live; the
// button pauses or replays it.
export function Hero({ c, demoHref }: { c: Content; demoHref?: string }) {
  const letter = useRef<HTMLDivElement>(null);
  const trip = useRef<SVGSVGElement>(null);
  const card = useRef<HTMLDivElement>(null);
  const toggle = useRef(() => {});
  const [motion, setMotion] = useState<'none' | 'playing' | 'paused'>('none');

  useEffect(() => {
    const el = letter.current;
    const svg = trip.current;
    const cardEl = card.current;
    if (!el || !svg || !cardEl) return;
    const path = svg.querySelector<SVGPathElement>('.trip-route')!;
    const fill = svg.querySelector<SVGPathElement>('.trip-backfill')!;
    const bus = svg.querySelector<SVGGElement>('.trip-bus')!;
    const len = path.getTotalLength();
    const place = (t: number) => {
      const p = path.getPointAtLength(t * len);
      const q = path.getPointAtLength(Math.min(len, t * len + 1));
      bus.setAttribute('transform', `translate(${p.x} ${p.y}) rotate(${(Math.atan2(q.y - p.y, q.x - p.x) * 180) / Math.PI})`);
    };
    const notes = [...cardEl.querySelectorAll<HTMLElement>('.card-note')];
    const stamps = [...cardEl.querySelectorAll<SVGElement>('.card-stamp')];
    const note = (k: number) => notes.forEach((n, i) => n.classList.toggle('on', i === k));
    const gapDash = `0 ${GAP[0] * len} ${(GAP[1] - GAP[0]) * len} ${len}`;
    fill.style.strokeDasharray = gapDash;
    // The dead zone: paper-coloured cuts across the route make it a crisp dashed stretch.
    const cuts = Array.from({ length: Math.floor(((GAP[1] - GAP[0]) * len) / 16) }, () => '10 6').join(' ');
    svg.querySelector<SVGPathElement>('.trip-gap-band')!.style.strokeDasharray = `0 ${GAP[0] * len + 6} ${cuts} 0 ${len}`;
    svg.querySelectorAll<SVGGElement>('.trip-stop').forEach((g, i) => {
      const p = path.getPointAtLength(STOPS[i] * len);
      g.setAttribute('transform', `translate(${p.x} ${p.y})`);
    });

    const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (reduced) {
      el.classList.add('open');
      place(0.36);
      return;
    }

    let alive = true;
    let kill = () => {};
    const run = async () => {
      const { gsap } = await import('gsap');
      if (!alive) return;
      gsap.set(stamps, { opacity: 0 });
      const state = { t: 0, fill: 0 };
      const stampIn = (s: SVGElement) => gsap.timeline()
        .fromTo(s, { opacity: 0, scale: 1.9 }, { opacity: 1, scale: 0.94, duration: 0.16, ease: 'power3.in', immediateRender: false })
        .to(s, { scale: 1, duration: 0.35, ease: 'back.out(3)' })
        .fromTo(cardEl, { y: 0 }, { y: 3, duration: 0.06, yoyo: true, repeat: 1, ease: 'none' }, 0.14);
      const tl = gsap.timeline({
        repeat: 1,
        repeatDelay: 0.8,
        onComplete: () => { note(0); place(0.36); fill.style.opacity = '0'; gsap.set(stamps[0], { opacity: 1 }); held = true; setMotion('paused'); },
      });
      let held = false;
      let seen = false;
      const sync = () => { if (seen && !held) tl.play(); else tl.pause(); };
      tl.set(stamps, { opacity: 0 }, 0)
        .call(() => { note(0); bus.classList.remove('ghost'); fill.style.strokeDashoffset = '0'; fill.style.opacity = '0'; })
        .set(state, { t: 0 })
        .to(state, { t: GAP[0], duration: 3.4, ease: 'sine.inOut', onUpdate: () => place(state.t) })
        .add(stampIn(stamps[0]), 0.7)
        .call(() => { note(1); bus.classList.add('ghost'); }, [], 3.4)
        .add(stampIn(stamps[1]), 3.8)
        // Signal is back: the queued positions upload and fill the gap, then the bus catches up.
        .call(() => { fill.style.opacity = '1'; bus.classList.remove('ghost'); }, [], 6.4)
        .fromTo(fill, { strokeDasharray: `0 ${GAP[0] * len} 0 ${len}` }, { strokeDasharray: `0 ${GAP[0] * len} ${(GAP[1] - GAP[0]) * len} ${len}`, duration: 0.5, ease: 'power2.out' }, 6.4)
        .set(state, { t: GAP[1] }, 6.9)
        .call(() => place(GAP[1]), [], 6.9)
        .to(state, { t: 1, duration: 1.4, ease: 'sine.out', onUpdate: () => place(state.t) }, 6.9)
        .call(() => note(2), [], 8.3)
        .add(stampIn(stamps[2]), 8.4)
        .to(stamps, { opacity: 0, duration: 0.5 }, 11.2);
      tl.pause();
      const io = new IntersectionObserver(([e]) => { seen = e.isIntersecting; sync(); });
      toggle.current = () => {
        held = !held;
        setMotion(held ? 'paused' : 'playing');
        if (!held && tl.totalProgress() === 1) tl.restart();
        sync();
      };
      kill = () => { io.disconnect(); tl.kill(); };

      const begin = () => { el.classList.add('open'); io.observe(el); setMotion('playing'); };
      // The letter is already open and readable. On wide screens with WebGL, at the top of the page,
      // three.js plays the flaps' shadows over it; nothing is ever hidden.
      const address = el.querySelector<HTMLElement>('.address')!;
      const wide = window.matchMedia('(min-width: 1000px)').matches;
      const gl = wide && window.scrollY < 40 && !!document.createElement('canvas').getContext('webgl2');
      if (!gl) { begin(); return; }
      const timeout = new Promise<'late'>(r => setTimeout(() => r('late'), 1200));
      const first = await Promise.race([import('./fold3d'), timeout]);
      if (!alive) return;
      if (first === 'late') { begin(); return; }
      await first.unfold(el, address.offsetWidth).catch(() => undefined);
      if (alive) begin();
    };
    place(0.36);
    run().catch(() => el.classList.add('open'));
    return () => { alive = false; kill(); };
  }, []);

  const states = c.fresh.demo;
  return (
    <section className="hero" aria-labelledby="hero-h1">
      <div className="letter" ref={letter}>
        <div className="panel address">
          <div className="address-top">
            <p className="mast"><span className="mast-name">Traqbus</span><span className="mast-line">{c.hero.eyebrow}</span></p>
            <Stamp />
          </div>
          <p className="to">{c.hero.to}</p>
          <h1 id="hero-h1"><span className="h1a">{c.hero.h1a}</span> <span className="h1b">{c.hero.h1b}</span></h1>
          <p className="lede">{c.hero.lede}</p>
          <div className="address-foot">
            <Pin code="110001" label={c.hero.pin} />
            <a className="textlink" href="#story">{c.hero.secondary}</a>
          </div>
        </div>
        <div className="panel inner">
          <div className="inner-top">
            {demoHref && <RegLabel href={demoHref} text={c.hero.primary} code="RD 110001 IN" className="hero-label" />}
          </div>
          <figure className="trip" role="img" aria-label={c.fresh.demoLabel}>
            <svg ref={trip} className="trip-map" viewBox="0 0 800 470" aria-hidden="true">
              <path className="trip-gap-band" d={ROUTE} style={{ strokeDasharray: '0 9999' }} />
              <path className="trip-route-base" d={ROUTE} />
              <path className="trip-route" d={ROUTE} pathLength={1} />
              <path className="trip-backfill" d={ROUTE} />
              <TripStops labels={c.card.stops} />
              <g className="trip-bus" transform="translate(302 296)">
                <rect x="-17" y="-9" width="34" height="18" rx="4" />
                <path d="M -9 -9 v 18 M 3 -9 v 18" />
              </g>
            </svg>
            <div className="buscard" ref={card} aria-hidden="true">
              <p className="card-head"><span className="card-bus">{c.card.bus}</span><span className="card-route">{c.card.route}</span></p>
              <div className="card-notes">
                {states.slice(0, 3).map((s, i) => <p key={s.label} className={`card-note ink-${s.tone}${i === 0 ? ' on' : ''}`}><strong>{s.label}</strong><span>{s.age}</span><span>{s.note}</span></p>)}
              </div>
              {states.slice(0, 3).map((s, i) => (
                <Postmark key={s.label} ring={s.label} mid={s.age} foot={c.card.bus} ink={s.tone as 'live'} className={`card-stamp s${i}`} />
              ))}
            </div>
          </figure>
          <p className="example">
            {c.card.example}{' '}
            {motion !== 'none' && <button type="button" className="link-btn" onClick={() => toggle.current()}>{motion === 'playing' ? c.story.pause : c.story.play}</button>}
          </p>
        </div>
      </div>
    </section>
  );
}

// Stops along the example route, placed by length so they sit on the path.
function TripStops({ labels }: { labels: readonly string[] }) {
  // Close to the true points; the effect snaps them onto the measured path.
  const pts: [number, number][] = [[70, 400], [302, 296], [480, 196], [720, 110]];
  return (
    <g className="trip-stops">
      {STOPS.map((_, i) => (
        <g key={i} className="trip-stop" transform={`translate(${pts[i][0]} ${pts[i][1]})`}>
          <circle r={i === 0 || i === 3 ? 11 : 8} />
          <text x={LABEL[i][0]} y={LABEL[i][1]} textAnchor={LABEL[i][2]}>{labels[i]}</text>
        </g>
      ))}
    </g>
  );
}
