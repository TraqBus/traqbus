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
      [[0, 333], [1, 166]].forEach(([l, y]) => gsap.from(`.layer[data-l="${l}"]`, { y, ease: 'none', scrollTrigger: scrub('.stack-svg', 'top 85%', 'center 45%') }));
      gsap.from('.stack-svg .route', { strokeDashoffset: 1, ease: 'none', scrollTrigger: scrub('.stack-svg', 'center 80%', 'center 40%') });
      // Each hour of the morning slides over the last one, which steps back.
      const scenes = gsap.utils.toArray<HTMLElement>('.scene');
      scenes.slice(0, -1).forEach((el, i) => gsap.to(el.querySelector('.scene-in'), { scale: 0.9, opacity: 0.25, ease: 'none', scrollTrigger: scrub(scenes[i + 1], 'top bottom', 'top top') }));
      gsap.from('.streets-route', { strokeDashoffset: 1, ease: 'none', scrollTrigger: scrub('.end', 'top 80%', 'bottom bottom') });
      gsap.fromTo('.word', { '--dot': '8%' }, { '--dot': '46%', ease: 'none', scrollTrigger: scrub('.foot', 'top bottom', 'bottom bottom') });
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
