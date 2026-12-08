'use client';
import { useEffect, useRef } from 'react';

// Hero backdrop: a dark city grid with buses gliding along glowing routes. Plain canvas 2D, no
// libraries. Pauses when off-screen or hidden, and draws one still frame for reduced motion.
type Route = { points: [number, number][]; hue: string; length: number };
type Bus = { route: Route; t: number; speed: number };

function buildRoutes(w: number, h: number, seed: number): Route[] {
  let s = seed;
  const rand = () => ((s = (s * 16807) % 2147483647) / 2147483647);
  const cell = Math.max(48, Math.min(w, h) / 9);
  const snap = (v: number) => Math.round(v / cell) * cell;
  const hues = ['56, 232, 176', '96, 165, 250', '56, 232, 176', '167, 139, 250'];
  return Array.from({ length: 7 }, (_, i) => {
    let x = snap(rand() * w);
    let y = snap(rand() * h);
    const points: [number, number][] = [[x, y]];
    for (let k = 0; k < 9; k++) {
      if (k % 2 === 0) x = snap(Math.min(w, Math.max(0, x + (rand() - 0.5) * w * 0.5)));
      else y = snap(Math.min(h, Math.max(0, y + (rand() - 0.5) * h * 0.6)));
      points.push([x, y]);
    }
    let length = 0;
    for (let k = 1; k < points.length; k++) length += Math.hypot(points[k][0] - points[k - 1][0], points[k][1] - points[k - 1][1]);
    return { points, hue: hues[i % hues.length], length: Math.max(length, 1) };
  });
}

function at(route: Route, t: number): [number, number] {
  let remaining = t * route.length;
  for (let k = 1; k < route.points.length; k++) {
    const [ax, ay] = route.points[k - 1];
    const [bx, by] = route.points[k];
    const seg = Math.hypot(bx - ax, by - ay);
    if (remaining <= seg) {
      const f = seg === 0 ? 0 : remaining / seg;
      return [ax + (bx - ax) * f, ay + (by - ay) * f];
    }
    remaining -= seg;
  }
  return route.points[route.points.length - 1];
}

export function RouteField() {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const canvas = ref.current;
    const ctx = canvas?.getContext('2d');
    if (!canvas || !ctx) return;
    const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    let routes: Route[] = [];
    let buses: Bus[] = [];
    let w = 0;
    let h = 0;
    let frame = 0;
    let visible = true;

    const resize = () => {
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      w = canvas.clientWidth;
      h = canvas.clientHeight;
      canvas.width = w * dpr;
      canvas.height = h * dpr;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      routes = buildRoutes(w, h, 42);
      buses = routes.flatMap((route, i) => [0, 0.5].map(o => ({ route, t: (o + i * 0.13) % 1, speed: 0.00004 + (i % 3) * 0.000015 })));
    };

    const draw = (dt: number) => {
      ctx.clearRect(0, 0, w, h);
      const cell = Math.max(48, Math.min(w, h) / 9);
      ctx.strokeStyle = 'rgba(148, 163, 184, 0.06)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      for (let x = 0; x <= w; x += cell) { ctx.moveTo(x + 0.5, 0); ctx.lineTo(x + 0.5, h); }
      for (let y = 0; y <= h; y += cell) { ctx.moveTo(0, y + 0.5); ctx.lineTo(w, y + 0.5); }
      ctx.stroke();
      for (const route of routes) {
        ctx.strokeStyle = `rgba(${route.hue}, 0.16)`;
        ctx.lineWidth = 2;
        ctx.beginPath();
        route.points.forEach(([x, y], k) => (k ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
        ctx.stroke();
      }
      for (const bus of buses) {
        bus.t = (bus.t + bus.speed * dt) % 1;
        const trail = 14;
        for (let k = trail; k >= 0; k--) {
          const [x, y] = at(bus.route, Math.max(0, bus.t - k * 0.004));
          ctx.fillStyle = `rgba(${bus.route.hue}, ${(1 - k / trail) * 0.35})`;
          ctx.beginPath();
          ctx.arc(x, y, 2.2, 0, Math.PI * 2);
          ctx.fill();
        }
        const [x, y] = at(bus.route, bus.t);
        const glow = ctx.createRadialGradient(x, y, 0, x, y, 18);
        glow.addColorStop(0, `rgba(${bus.route.hue}, 0.55)`);
        glow.addColorStop(1, `rgba(${bus.route.hue}, 0)`);
        ctx.fillStyle = glow;
        ctx.beginPath();
        ctx.arc(x, y, 18, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = `rgb(${bus.route.hue})`;
        ctx.beginPath();
        ctx.arc(x, y, 4, 0, Math.PI * 2);
        ctx.fill();
      }
    };

    let last = performance.now();
    const loop = (now: number) => {
      // Small screens draw at ~30 fps to save battery.
      if (w < 700 && now - last < 32) { frame = requestAnimationFrame(loop); return; }
      const dt = Math.min(now - last, 64);
      last = now;
      if (visible) draw(dt);
      frame = requestAnimationFrame(loop);
    };
    resize();
    if (reduced) draw(0);
    else frame = requestAnimationFrame(loop);
    const observer = new IntersectionObserver(([entry]) => { visible = entry.isIntersecting; });
    observer.observe(canvas);
    window.addEventListener('resize', resize);
    return () => {
      cancelAnimationFrame(frame);
      observer.disconnect();
      window.removeEventListener('resize', resize);
    };
  }, []);
  return <canvas ref={ref} className="route-field" aria-hidden="true" />;
}
