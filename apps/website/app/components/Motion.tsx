'use client';
import { useEffect, useState } from 'react';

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
const STATES = [
  { label: 'Live', tone: 'live', age: 'Updated 4s ago', note: 'Bus is 1.2 km from your stop' },
  { label: 'Signal delayed', tone: 'warn', age: 'Updated 41s ago', note: 'The bus may be in a low-signal area' },
  { label: 'Trip completed', tone: 'idle', age: 'Dropped at school 7:52', note: 'No location is shown after the trip' },
] as const;

export function FreshnessDemo() {
  const [i, setI] = useState(0);
  useEffect(() => {
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    const t = setInterval(() => setI(v => (v + 1) % STATES.length), 3200);
    return () => clearInterval(t);
  }, []);
  const s = STATES[i];
  return (
    <div className="phone" aria-label="Example of the parent app showing bus freshness states">
      <div className="phone-map">
        <div className={`phone-bus ${s.tone}`} />
        <svg className="phone-route" viewBox="0 0 200 260" aria-hidden="true">
          <path d="M20 240 L20 170 L90 170 L90 90 L170 90 L170 20" />
        </svg>
      </div>
      <div className="phone-sheet">
        <div className="phone-handle" />
        <p className={`phone-status ${s.tone}`} aria-live="polite"><span className="dot" />{s.label}</p>
        <p className="phone-age">{s.age}</p>
        <p className="phone-note">{s.note}</p>
      </div>
    </div>
  );
}
