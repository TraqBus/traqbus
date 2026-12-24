'use client';
import { useEffect, useRef } from 'react';

// The morning sky behind the first screen: clouds printed as a halftone of white dots, drifting
// slowly. Drawn on a small grid, about 24 frames a second, only while on screen. With reduced
// motion it draws once and stays still.
const STEP = 10;
const hash = (x: number, y: number) => { const h = Math.sin(x * 127.1 + y * 311.7) * 43758.5453; return h - Math.floor(h); };
function noise(x: number, y: number) {
  const xi = Math.floor(x), yi = Math.floor(y), xf = x - xi, yf = y - yi;
  const u = xf * xf * (3 - 2 * xf), v = yf * yf * (3 - 2 * yf);
  const a = hash(xi, yi), b = hash(xi + 1, yi), c = hash(xi, yi + 1), d = hash(xi + 1, yi + 1);
  return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
}
export const cloud = (x: number, y: number) => { let n = 0, amp = 0.5, f = 1; for (let o = 0; o < 4; o++) { n += amp * noise(x * f, y * f); f *= 2.03; amp *= 0.5; } return n; };

export function Sky() {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const cv = ref.current!, g = cv.getContext('2d')!;
    const still = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    let w = 0, h = 0, raf = 0, last = 0, on = true;
    const size = () => { const r = Math.min(devicePixelRatio, 1.5); w = cv.clientWidth; h = cv.clientHeight; cv.width = w * r; cv.height = h * r; g.setTransform(r, 0, 0, r, 0, 0); };
    const draw = (t: number) => {
      g.clearRect(0, 0, w, h); g.fillStyle = '#fff';
      const drift = t / 42000;
      for (let y = STEP / 2; y < h; y += STEP) {
        const band = Math.max(0, 1 - Math.abs(y / h - 0.42) * 1.9); // clouds gather mid sky, thin out at the top and horizon
        if (band <= 0) continue;
        for (let x = STEP / 2; x < w; x += STEP) {
          const n = cloud(x / 420 + drift, y / 210);
          const side = w > 860 ? 0.15 + 0.85 * Math.min(1, Math.max(0, (x / w - 0.3) / 0.3)) : 0.5; // keep the text side of the sky clear
          const c = Math.min(1, Math.max(0, (n - 0.48) / 0.2)) * band * side;
          if (c < 0.06) continue;
          g.globalAlpha = 0.35 + c * 0.6;
          g.beginPath(); g.arc(x, y, c * STEP * 0.52, 0, 6.2832); g.fill();
        }
      }
      g.globalAlpha = 1;
    };
    const loop = (t: number) => { raf = requestAnimationFrame(loop); if (!on || t - last < 42) return; last = t; draw(t); };
    size(); draw(0);
    const ro = new ResizeObserver(() => { size(); draw(last); }); ro.observe(cv);
    const io = new IntersectionObserver(([e]) => { on = e.isIntersecting; }); io.observe(cv);
    if (!still) raf = requestAnimationFrame(loop);
    return () => { cancelAnimationFrame(raf); ro.disconnect(); io.disconnect(); };
  }, []);
  return <canvas ref={ref} className="sky" aria-hidden="true" />;
}
