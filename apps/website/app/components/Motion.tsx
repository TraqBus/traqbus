'use client';
import { useEffect } from 'react';
import gsap from 'gsap';
import { ScrollTrigger } from 'gsap/ScrollTrigger';
import { SplitText } from 'gsap/SplitText';
import Lenis from 'lenis';

// Page motion, added after load: the page reads the same without it. The story picture follows
// the step in view for everyone; smooth scroll, reveals and drift only without reduced motion.
export function Motion() {
  useEffect(() => {
    gsap.registerPlugin(ScrollTrigger, SplitText);
    const stage = document.querySelector<HTMLElement>('.stage');
    const steps = gsap.utils.toArray<HTMLElement>('.step');
    const still = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    let lenis: Lenis | undefined;
    document.documentElement.dataset.story = ''; // dims the steps not in view, only once something lights them
    const ctx = gsap.context(() => {
      steps.forEach((el, i) => ScrollTrigger.create({ trigger: el, start: 'top 55%', end: 'bottom 55%', onToggle: s => { if (s.isActive && stage) stage.dataset.at = String(i); } }));
      if (still) return;
      gsap.to('.progress', { scaleX: 1, ease: 'none', scrollTrigger: { start: 0, end: 'max', scrub: true } });
      gsap.utils.toArray<HTMLElement>('main h2').forEach(h => SplitText.create(h, {
        type: 'lines', mask: 'lines', autoSplit: true,
        onSplit: self => gsap.from(self.lines, { yPercent: 105, duration: 1.1, stagger: 0.08, ease: 'expo.out', scrollTrigger: { trigger: h, start: 'top 88%', once: true } }),
      }));
      gsap.utils.toArray<HTMLElement>('[data-rise]').forEach(el => gsap.from(el, { y: 32, opacity: 0, duration: 1, ease: 'power3.out', scrollTrigger: { trigger: el, start: 'top 90%', once: true } }));
      gsap.utils.toArray<HTMLElement>('[data-drift]').forEach(el => gsap.to(el, { yPercent: Number(el.dataset.drift || -18), ease: 'none', scrollTrigger: { trigger: el.closest('section') ?? el, start: 'top top', end: 'bottom top', scrub: true } }));
      gsap.utils.toArray<HTMLElement>('[data-lift]').forEach(el => gsap.fromTo(el, { y: Number(el.dataset.lift) }, { y: -Number(el.dataset.lift), ease: 'none', scrollTrigger: { trigger: el, start: 'top bottom', end: 'bottom top', scrub: true } }));
      lenis = new Lenis({ anchors: true, autoRaf: false });
      lenis.on('scroll', ScrollTrigger.update);
      gsap.ticker.add(raf);
      gsap.ticker.lagSmoothing(0);
    });
    function raf(t: number) { lenis?.raf(t * 1000); }
    return () => { gsap.ticker.remove(raf); lenis?.destroy(); ctx.revert(); };
  }, []);
  return null;
}
