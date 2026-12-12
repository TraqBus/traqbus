'use client';
import { useEffect, useRef, useState } from 'react';

// Adds .in to .reveal elements as they scroll into view. CSS does the motion, and
// reduced-motion users get the content immediately.
export function RevealOnScroll() {
  useEffect(() => {
    const items = document.querySelectorAll('.reveal');
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      items.forEach(el => el.classList.add('in'));
      return;
    }
    const observer = new IntersectionObserver(entries => {
      for (const entry of entries) if (entry.isIntersecting) { entry.target.classList.add('in'); observer.unobserve(entry.target); }
    }, { rootMargin: '0px 0px -10% 0px' });
    items.forEach(el => observer.observe(el));
    return () => observer.disconnect();
  }, []);
  return null;
}

// A small product mock: the parent's view cycling through the honest freshness states.
type State = { label: string; tone: string; age: string; note: string };

export function FreshnessDemo({ states, label }: { states: readonly State[]; label: string }) {
  const [i, setI] = useState(0);
  const [visible, setVisible] = useState(false);
  const root = useRef<HTMLElement>(null);
  useEffect(() => {
    const el = root.current;
    if (!el) return;
    const io = new IntersectionObserver(([e]) => setVisible(e.isIntersecting), { threshold: 0.2 });
    io.observe(el);
    return () => io.disconnect();
  }, []);
  useEffect(() => {
    if (!visible || window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    const t = setInterval(() => setI(v => (v + 1) % states.length), 3200);
    return () => clearInterval(t);
  }, [visible, states.length]);
  const s = states[i];
  // Decorative cycle: the text alternative is the label, which describes all three states.
  return (
    <figure className="phone" ref={root} role="img" aria-label={label}>
      <div className="phone-map">
        <div className={`phone-bus ${s.tone}`} />
        <svg className="phone-route" viewBox="0 0 200 260" aria-hidden="true">
          <path d="M20 240 L20 170 L90 170 L90 90 L170 90 L170 20" />
        </svg>
      </div>
      <div className="phone-sheet" aria-hidden="true">
        <div className="phone-handle" />
        <p className={`phone-status ${s.tone}`}><span className="dot" />{s.label}</p>
        <p className="phone-age">{s.age}</p>
        <p className="phone-note">{s.note}</p>
      </div>
    </figure>
  );
}
