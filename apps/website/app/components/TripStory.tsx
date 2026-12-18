'use client';
import { useEffect, useRef, useState } from 'react';
import type { Content } from '../content';
import { Postmark, type Ink } from './Postal';

type Story = Content['story'];
type Phone = Content['phone'];

// "A school morning": a timeline on the left, the parent's phone on the right. It plays through the
// steps on its own until the reader picks one (or prefers reduced motion), then stays put.
export function TripStory({ story, phone }: { story: Story; phone: Phone }) {
  const [i, setI] = useState(0);
  const [playing, setPlaying] = useState(true);
  const root = useRef<HTMLDivElement>(null);
  const [visible, setVisible] = useState(false);

  useEffect(() => {
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) setPlaying(false);
    const el = root.current;
    if (!el) return;
    const io = new IntersectionObserver(([e]) => setVisible(e.isIntersecting), { threshold: 0.3 });
    io.observe(el);
    return () => io.disconnect();
  }, []);
  useEffect(() => {
    if (!playing || !visible) return;
    const t = setInterval(() => setI(v => (v + 1) % story.steps.length), 4200);
    return () => clearInterval(t);
  }, [playing, visible, story.steps.length]);

  const s = story.steps[i];
  // Bus position along the route for each step: start, approaching, at the stop, dead zone, school.
  const pos = [[18, 86], [40, 62], [52, 48], [70, 34], [86, 14]][i] ?? [50, 50];
  return (
    <div className="story" ref={root}>
      <div className="story-steps">
        <ol>
          {story.steps.map((step, k) => (
            <li key={step.time}>
              <button type="button" className={`story-step${k === i ? ' on' : ''}`} aria-current={k === i ? 'step' : undefined}
                onClick={() => { setI(k); setPlaying(false); }}>
                <span className="story-time">{step.time}</span>
                <span className="story-who">{step.who}</span>
                <span className="story-title">{step.title}</span>
                <span className="story-body">{step.body}</span>
                {k === i && playing && <span className="story-progress" aria-hidden="true" key={`p${i}`} />}
              </button>
            </li>
          ))}
        </ol>
        <p className="story-hint">
          {story.hint}{' '}
          <button type="button" className="link-btn" onClick={() => setPlaying(p => !p)}>{playing ? story.pause : story.play}</button>
        </p>
      </div>
      <div className="story-phone-wrap">
        <figure className="phone" role="img" aria-label={phone.appLabel}>
          <div className="phone-map">
            <svg className="story-route" viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">
              <path d="M18 86 L28 78 L40 62 L52 48 L62 42 L70 34 L80 22 L86 14" />
              <circle cx="52" cy="48" r="2.4" className="story-stop" />
              <rect x="82" y="8" width="9" height="7" rx="1.5" className="story-school" />
            </svg>
            <div className={`phone-bus ${s.tone}`} style={{ left: `calc(${pos[0]}% - 11px)`, top: `calc(${pos[1] * 0.62}% - 11px)` }} />
          </div>
          {s.push && (
            <div className="push" key={`push${i}`} aria-hidden="true">
              <span className="push-icon" aria-hidden="true" />
              <span className="push-text"><strong>{phone.notice}</strong><span>{s.push}</span></span>
              <span className="push-now">{phone.now}</span>
            </div>
          )}
          <div className="phone-sheet" aria-hidden="true">
            <div className="phone-handle" />
            <div className="phone-row"><Postmark ring={s.status} mid={s.time} ink={s.tone as Ink} waves={false} className="still phone-stamp" /><p className={`phone-status ${s.tone}`}>{s.status}</p></div>
            <p className="phone-note">{s.line}</p>
          </div>
        </figure>
        {/* One live region, always mounted; it speaks only for a step the reader picked, so the
            autoplay does not read every step aloud. */}
        <p className="sr-only" aria-live="polite">{playing ? '' : [s.push, s.status, s.line].filter(Boolean).join('. ')}</p>
      </div>
    </div>
  );
}
