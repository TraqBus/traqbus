'use client';
import { useEffect, useRef } from 'react';

// One route line runs down the page: down one gutter through a section, across the page at the
// seam (that run is the divider), down the other gutter through the next. It draws as the reader
// scrolls, a small bus rides its head, and each section's postmark stamps when it arrives.
// Without JS the CSS perforation rows still divide the sections; reduced motion gets the whole
// route drawn and every stamp set, with native scrolling.
export function PageMotion() {
  const svg = useRef<SVGSVGElement>(null);

  useEffect(() => {
    const el = svg.current;
    const host = el?.parentElement;
    if (!el || !host) return;
    const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const route = el.querySelector<SVGPathElement>('.route-drawn')!;
    const base = el.querySelector<SVGPathElement>('.route-base')!;
    const stops = el.querySelector<SVGGElement>('.route-stops')!;
    const bus = el.querySelector<SVGGElement>('.route-bus')!;
    let len = 0;
    let ys: number[] = [];
    const N = 600;

    const build = () => {
      const hostBox = host.getBoundingClientRect();
      const sections = [...host.querySelectorAll<HTMLElement>(':scope > [data-route]')];
      const wrap = host.querySelector<HTMLElement>('.wrap');
      if (!sections.length || !wrap) return;
      const w = wrap.getBoundingClientRect();
      const side = Math.max(8, Math.min(30, (w.left - hostBox.left) + parseFloat(getComputedStyle(wrap).paddingLeft) / 2));
      const L = side;
      const R = hostBox.width - side;
      const r = Math.min(28, side * 1.4);
      const tops = sections.map(s => s.offsetTop);
      const end = sections[sections.length - 1].offsetTop + sections[sections.length - 1].offsetHeight - 120;
      el.setAttribute('viewBox', `0 0 ${hostBox.width} ${host.scrollHeight}`);
      let d = `M ${L} ${tops[0] + 24}`;
      const marks: string[] = [];
      tops.forEach((top, i) => {
        const x = i % 2 ? R : L;
        marks.push(`<circle cx="${x}" cy="${top + 64}" r="7"/>`);
        const next = tops[i + 1];
        if (next === undefined) { d += ` L ${x} ${end}`; marks.push(`<circle class="terminal" cx="${x}" cy="${end}" r="11"/>`); return; }
        const nx = i % 2 ? L : R;
        const dir = nx > x ? 1 : -1;
        d += ` L ${x} ${next - r} Q ${x} ${next} ${x + dir * r} ${next} L ${nx - dir * r} ${next} Q ${nx} ${next} ${nx} ${next + r}`;
      });
      route.setAttribute('d', d);
      base.setAttribute('d', d);
      stops.innerHTML = marks.join('');
      len = route.getTotalLength();
      ys = Array.from({ length: N + 1 }, (_, k) => route.getPointAtLength((k / N) * len).y);
      route.style.strokeDasharray = `${len} ${len}`;
      route.style.strokeDashoffset = reduced ? '0' : `${len}`;
    };

    // Length of route whose head sits at page height y (ys is non-decreasing).
    const lengthAt = (y: number) => {
      let lo = 0, hi = N;
      while (lo < hi) { const m = (lo + hi) >> 1; if (ys[m] < y) lo = m + 1; else hi = m; }
      return (lo / N) * len;
    };

    build();
    if (reduced) {
      bus.style.display = 'none';
      const ro = new ResizeObserver(build);
      ro.observe(host);
      return () => ro.disconnect();
    }

    let alive = true;
    let cleanup = () => {};
    (async () => {
      const [{ gsap }, { ScrollTrigger }, { default: Lenis }] = await Promise.all([import('gsap'), import('gsap/ScrollTrigger'), import('lenis')]);
      if (!alive) return;
      gsap.registerPlugin(ScrollTrigger);
      // Smooth scrolling for mouse and trackpad only: phones keep their native touch scrolling,
      // which is smoother and cheaper on low-end Android.
      const lenis = window.matchMedia('(pointer: fine)').matches ? new Lenis({ lerp: 0.11 }) : null;
      lenis?.on('scroll', ScrollTrigger.update);
      const tick = (t: number) => lenis?.raf(t * 1000);
      gsap.ticker.add(tick);
      gsap.ticker.lagSmoothing(0);

      // In-page links glide with Lenis and still move focus, so keyboard users land in place.
      const onClick = (e: MouseEvent) => {
        const a = (e.target as Element).closest?.('a[href^="#"]') as HTMLAnchorElement | null;
        if (!lenis || !a || a.classList.contains('skip')) return;
        const target = document.getElementById(a.hash.slice(1));
        if (!target) return;
        e.preventDefault();
        lenis.scrollTo(target, { offset: -72, duration: 1.1 });
        history.pushState(null, '', a.hash);
        if (!target.hasAttribute('tabindex')) target.setAttribute('tabindex', '-1');
        target.focus({ preventScroll: true });
      };
      document.addEventListener('click', onClick);

      const drawn = { v: 0 };
      const setDraw = gsap.quickTo(drawn, 'v', { duration: 0.6, ease: 'power3.out', onUpdate: () => {
        route.style.strokeDashoffset = `${len - drawn.v}`;
        const p = route.getPointAtLength(Math.max(0, drawn.v));
        const q = route.getPointAtLength(Math.max(0, drawn.v - 2));
        bus.setAttribute('transform', `translate(${p.x} ${p.y}) rotate(${(Math.atan2(p.y - q.y, p.x - q.x) * 180) / Math.PI})`);
        bus.style.opacity = drawn.v > 4 ? '1' : '0';
      } });
      const follow = () => {
        const y = window.scrollY + window.innerHeight * 0.62 - (host.getBoundingClientRect().top + window.scrollY);
        setDraw(lengthAt(y));
      };
      if (lenis) lenis.on('scroll', follow);
      else window.addEventListener('scroll', follow, { passive: true });
      follow();

      const ro = new ResizeObserver(() => { build(); follow(); ScrollTrigger.refresh(); });
      ro.observe(host);

      // Each section's postmark lands once, like a hand stamp: fast down, small rebound.
      const stamps = gsap.utils.toArray<SVGElement>('[data-route] [data-stamp]:not(.still)');
      stamps.forEach(s => {
        gsap.timeline({ scrollTrigger: { trigger: s, start: 'top 82%', once: true } })
          .fromTo(s, { opacity: 0, scale: 1.8, rotate: -14 }, { opacity: 1, scale: 0.95, rotate: -4, duration: 0.17, ease: 'power3.in', immediateRender: true })
          .to(s, { scale: 1, duration: 0.4, ease: 'back.out(3)' });
      });

      cleanup = () => {
        document.removeEventListener('click', onClick);
        ro.disconnect();
        ScrollTrigger.getAll().forEach(t => t.kill());
        gsap.ticker.remove(tick);
        lenis?.destroy();
        window.removeEventListener('scroll', follow);
      };
    })();
    return () => { alive = false; cleanup(); };
  }, []);

  return (
    <svg ref={svg} className="route-field" aria-hidden="true" preserveAspectRatio="none">
      <path className="route-base" d="" />
      <path className="route-drawn" d="" />
      <g className="route-stops" />
      <g className="route-bus" style={{ opacity: 0 }}>
        <rect x="-13" y="-7" width="26" height="14" rx="3" />
        <path d="M -6 -7 v 14 M 3 -7 v 14" />
      </g>
    </svg>
  );
}
