'use client';
import { useEffect } from 'react';
import gsap from 'gsap';
import { ScrollTrigger } from 'gsap/ScrollTrigger';
import { SplitText } from 'gsap/SplitText';
import Lenis from 'lenis';

// Page motion, added after load: the page reads the same without it. The nav turns solid past the
// first screen for everyone; smooth scroll and every scroll effect only without reduced motion.
export function Motion() {
  useEffect(() => {
    gsap.registerPlugin(ScrollTrigger, SplitText);
    const still = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const nav = document.querySelector('.nav');
    let lenis: Lenis | undefined;
    const off: (() => void)[] = [];
    const ctx = gsap.context(() => {
      ScrollTrigger.create({ trigger: '.now', start: 'bottom 72px', onEnter: () => nav?.classList.add('solid'), onLeaveBack: () => nav?.classList.remove('solid') });
      if (still) return;
      const scrub = (trigger: Element | string, start = 'top bottom', end = 'bottom top') => ({ trigger, start, end, scrub: true });
      gsap.utils.toArray<HTMLElement>('main h2').forEach(h => SplitText.create(h, {
        type: 'lines', mask: 'lines', autoSplit: true,
        onSplit: self => gsap.from(self.lines, { yPercent: 105, duration: 1.2, stagger: 0.09, ease: 'expo.out', scrollTrigger: { trigger: h, start: 'top 88%', once: true } }),
      }));
      gsap.utils.toArray<HTMLElement>('[data-rise]').forEach(el => gsap.from(el, { y: 36, opacity: 0, duration: 1, ease: 'power3.out', scrollTrigger: { trigger: el, start: 'top 90%', once: true } }));
      gsap.utils.toArray<HTMLElement>('[data-drift]').forEach(el => gsap.to(el, { yPercent: Number(el.dataset.drift || -18), ease: 'none', scrollTrigger: scrub('.now', 'top top') }));
      gsap.utils.toArray<HTMLElement>('[data-lift]').forEach(el => gsap.fromTo(el, { y: Number(el.dataset.lift) }, { y: -Number(el.dataset.lift), ease: 'none', scrollTrigger: scrub(el) }));
      // The diagram starts as one pile and opens into its three plates.
      [[0, 110], [1, 55]].forEach(([l, y]) => gsap.from(`.layer[data-l="${l}"]`, { yPercent: y, ease: 'none', scrollTrigger: scrub('.stack-art', 'top 85%', 'center 50%') }));
      // Numbers count up the first time they come into view.
      gsap.utils.toArray<HTMLElement>('.facts-in b').forEach(b => {
        const m = /^(\d+)(.*)$/s.exec(b.textContent || ''); if (!m || m[1] === '0') return;
        const o = { v: 0 }, n = Number(m[1]);
        gsap.to(o, { v: n, duration: 1.6, ease: 'power2.out', scrollTrigger: { trigger: b, start: 'top 90%', once: true }, onUpdate: () => { b.textContent = Math.round(o.v) + m[2]; } });
      });
      // Each hour of the morning slides over the last one, which steps back.
      const scenes = gsap.utils.toArray<HTMLElement>('.scene');
      scenes.slice(0, -1).forEach((el, i) => gsap.to(el.querySelector('.scene-in'), { scale: 0.9, opacity: 0.25, ease: 'none', scrollTrigger: scrub(scenes[i + 1], 'top bottom', 'top top') }));
      gsap.from('.streets-route', { strokeDashoffset: 1, ease: 'none', scrollTrigger: scrub('.end', 'top 80%', 'bottom bottom') });
      if (matchMedia('(hover: hover)').matches) pointer(off);
      lenis = new Lenis({ anchors: true, autoRaf: false });
      lenis.on('scroll', ScrollTrigger.update);
      gsap.ticker.add(raf);
      gsap.ticker.lagSmoothing(0);
    });
    function raf(t: number) { lenis?.raf(t * 1000); }
    return () => { gsap.ticker.remove(raf); lenis?.destroy(); ctx.revert(); off.forEach(f => f()); };
  }, []);
  return null;
}

// Pointer touches, for mice and trackpads only: buttons lean toward the pointer, the diagram tilts
// and its plates part by depth, and lit panels follow the pointer with a soft light.
function pointer(off: (() => void)[]) {
  const on = <K extends keyof HTMLElementEventMap>(el: HTMLElement, type: K, fn: (e: HTMLElementEventMap[K]) => void) => { el.addEventListener(type, fn); off.push(() => el.removeEventListener(type, fn)); };
  gsap.utils.toArray<HTMLElement>('.btn, .lang, .end .soon').forEach(el => {
    const x = gsap.quickTo(el, 'x', { duration: 0.5, ease: 'power3' }), y = gsap.quickTo(el, 'y', { duration: 0.5, ease: 'power3' });
    on(el, 'pointermove', e => { const b = el.getBoundingClientRect(); x((e.clientX - b.left - b.width / 2) * 0.25); y((e.clientY - b.top - b.height / 2) * 0.35); });
    on(el, 'pointerleave', () => { x(0); y(0); });
  });
  const art = document.querySelector<HTMLElement>('.stack-art');
  if (art) {
    const tilt = art.querySelector('.stack-tilt')!, rx = gsap.quickTo(tilt, 'rotationX', { duration: 0.8, ease: 'power3' }), ry = gsap.quickTo(tilt, 'rotationY', { duration: 0.8, ease: 'power3' });
    const xs = gsap.utils.toArray<HTMLElement>('.layer', art).map(l => [gsap.quickTo(l, 'x', { duration: 0.9, ease: 'power3' }), Number(l.dataset.l)] as const);
    on(art, 'pointermove', e => { const b = art.getBoundingClientRect(), u = (e.clientX - b.left) / b.width - 0.5, v = (e.clientY - b.top) / b.height - 0.5; rx(-v * 8); ry(u * 10); xs.forEach(([x, l]) => x(u * (2 - l) * 14)); });
    on(art, 'pointerleave', () => { rx(0); ry(0); xs.forEach(([x]) => x(0)); });
  }
  gsap.utils.toArray<HTMLElement>('.pane, .planner-out, .cell, .now-card').forEach(el => on(el, 'pointermove', e => {
    const b = el.getBoundingClientRect(); el.style.setProperty('--mx', `${e.clientX - b.left}px`); el.style.setProperty('--my', `${e.clientY - b.top}px`);
  }));
}
