'use client';
import { useEffect, useRef } from 'react';

// Two dot fields that answer the pointer. The sky behind the first screen prints drifting clouds
// as white dots; the wordmark at the foot prints Traqbus as black dots that grow as the page ends.
// Moving over either sends a wave of dots out from the pointer. About 24 frames a second, only
// while on screen; with reduced motion each draws once and stays still.
const STEP = 10;
const hash = (x: number, y: number) => { const h = Math.sin(x * 127.1 + y * 311.7) * 43758.5453; return h - Math.floor(h); };
function noise(x: number, y: number) {
  const xi = Math.floor(x), yi = Math.floor(y), xf = x - xi, yf = y - yi;
  const u = xf * xf * (3 - 2 * xf), v = yf * yf * (3 - 2 * yf);
  const a = hash(xi, yi), b = hash(xi + 1, yi), c = hash(xi, yi + 1), d = hash(xi + 1, yi + 1);
  return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
}
export const cloud = (x: number, y: number) => { let n = 0, amp = 0.5, f = 1; for (let o = 0; o < 4; o++) { n += amp * noise(x * f, y * f); f *= 2.03; amp *= 0.5; } return n; };
const clamp = (v: number) => Math.min(1, Math.max(0, v));

type Wave = { x: number; y: number; t: number };
// How strongly the waves light a dot at (x, y) at time t: rings that spread and fade, plus a soft glow at the pointer.
export function waveAt(waves: Wave[], x: number, y: number, t: number, here: Wave | null) {
  let k = 0;
  for (const w of waves) {
    const age = (t - w.t) / 1000, r = age * 420, d = Math.hypot(x - w.x, y - w.y) - r;
    k += Math.exp(-(d * d) / 1800) * Math.max(0, 1 - age / 1.6);
  }
  if (here) { const d2 = (x - here.x) ** 2 + (y - here.y) ** 2; k += 0.4 * Math.exp(-d2 / 6000); }
  return Math.min(1, k);
}

function useDots(kind: 'sky' | 'word') {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const cv = ref.current!, g = cv.getContext('2d')!, host = cv.parentElement!.closest('section, footer') as HTMLElement;
    const still = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    let w = 0, h = 0, raf = 0, last = 0, on = true, sent = 0, mask: Float32Array | null = null, cols = 0;
    const waves: Wave[] = []; let here: Wave | null = null;
    const size = () => {
      const r = Math.min(devicePixelRatio, 1.5); w = cv.clientWidth; h = cv.clientHeight; cv.width = w * r; cv.height = h * r; g.setTransform(r, 0, 0, r, 0, 0);
      if (kind !== 'word' || !w || !h) return;
      // The letters, drawn once off screen in the word's own font, then read back as a coverage grid.
      const text = cv.previousElementSibling as HTMLElement, cs = getComputedStyle(text), o = document.createElement('canvas').getContext('2d', { willReadFrequently: true })!;
      o.canvas.width = w; o.canvas.height = h; o.font = `${cs.fontWeight} ${cs.fontSize} ${cs.fontFamily}`; o.letterSpacing = cs.letterSpacing; o.textAlign = 'center'; o.textBaseline = 'alphabetic';
      const m = o.measureText('Traqbus'), fs = parseFloat(cs.fontSize);
      o.fillText('Traqbus', w / 2, (fs - m.fontBoundingBoxAscent - m.fontBoundingBoxDescent) / 2 + m.fontBoundingBoxAscent);
      const px = o.getImageData(0, 0, w, h).data; cols = Math.ceil(w / STEP); mask = new Float32Array(cols * Math.ceil(h / STEP));
      for (let j = 0; j * STEP < h; j++) for (let i = 0; i < cols; i++) { const x = Math.min(w - 1, i * STEP + STEP / 2), y = Math.min(h - 1, j * STEP + STEP / 2); mask[j * cols + i] = px[(y * w + x) * 4 + 3] / 255; }
    };
    const draw = (t: number) => {
      g.clearRect(0, 0, w, h); g.fillStyle = kind === 'sky' ? '#fff' : '#0b1020';
      while (waves.length && t - waves[0].t > 1600) waves.shift();
      const lit = waves.length > 0 || here !== null, drift = t / 42000;
      // How far the foot has come into view: the letters print in as the page ends.
      const grow = kind === 'word' ? (still ? 1 : clamp((innerHeight - host.getBoundingClientRect().top) / host.offsetHeight)) : 1;
      for (let j = 0, y = STEP / 2; y < h; j++, y += STEP) {
        const band = kind === 'sky' ? Math.max(0, 1 - Math.abs(y / h - 0.42) * 1.9) : 1; // clouds gather mid sky
        if (band <= 0 && !lit) continue;
        for (let i = 0, x = STEP / 2; x < w; i++, x += STEP) {
          let c: number;
          if (kind === 'sky') {
            const side = w > 860 ? 0.15 + 0.85 * clamp((x / w - 0.3) / 0.3) : 0.5; // keep the text side of the sky clear
            c = band > 0 ? clamp((cloud(x / 420 + drift, y / 210) - 0.48) / 0.2) * band * side : 0;
          } else c = (mask ? mask[j * cols + i] : 0) * (0.25 + 0.75 * grow);
          const k = lit ? waveAt(waves, x, y, t, here) : 0;
          const r = Math.min(1, Math.max(c, k * (kind === "sky" ? 0.55 : 0.5)) + (c > 0.05 ? k * 0.3 : 0));
          if (r < 0.06) continue;
          g.globalAlpha = kind === 'sky' ? 0.35 + r * 0.6 : (c > 0.05 ? 1 : 0.3 + k * 0.4);
          g.beginPath(); g.arc(x, y, r * STEP * (kind === "sky" ? 0.52 : 0.4), 0, 6.2832); g.fill();
        }
      }
      g.globalAlpha = 1;
    };
    const loop = (t: number) => { raf = requestAnimationFrame(loop); if (!on || t - last < 42) return; last = t; draw(t); };
    const at = (e: PointerEvent) => { const b = cv.getBoundingClientRect(); return { x: e.clientX - b.left, y: e.clientY - b.top, t: performance.now() }; };
    const move = (e: PointerEvent) => { here = at(e); if (here.t - sent > 140 && waves.length < 10) { waves.push(here); sent = here.t; } };
    const down = (e: PointerEvent) => { waves.push(at(e)); };
    const leave = () => { here = null; };
    document.fonts.ready.then(() => { size(); draw(last); cv.parentElement!.dataset.live = ''; });
    const ro = new ResizeObserver(() => { size(); draw(last); }); ro.observe(cv);
    const io = new IntersectionObserver(([e]) => { on = e.isIntersecting; }); io.observe(cv);
    if (!still) {
      raf = requestAnimationFrame(loop);
      host.addEventListener('pointermove', move); host.addEventListener('pointerdown', down); host.addEventListener('pointerleave', leave);
    }
    return () => { cancelAnimationFrame(raf); ro.disconnect(); io.disconnect(); host.removeEventListener('pointermove', move); host.removeEventListener('pointerdown', down); host.removeEventListener('pointerleave', leave); };
  }, [kind]);
  return ref;
}

export function Sky() {
  return <canvas ref={useDots('sky')} className="sky" aria-hidden="true" />;
}

// The wordmark: the text stays in the page (a CSS halftone without script); the canvas draws over it once fonts load.
export function Word() {
  return (
    <div className="word-box" aria-hidden="true">
      <p className="word">Traqbus</p>
      <canvas ref={useDots('word')} className="word-dots" />
    </div>
  );
}
