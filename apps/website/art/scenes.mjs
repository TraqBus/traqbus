import * as K from './kit.mjs'; import { shoot, oblique, persp, fonts } from './studio.mjs'; export { fonts };
const { put, group, C, kid, adult } = K;
const CROWD = [[0, 1], [1, 1, { girl: false }], [2, 1], [4, 1, { skin: 3 }], [5, 1, { girl: false }], [0, -1], [3, -1], [5, -1]];
// The street: x runs 0 to 72 and matches the numbers in Now.tsx.
export const WORLD = { w: 72, h: 8.4, y0: -1.6 };
function street() {
  const back = group(), front = group(), B = (o, x, z, ry = 0, y = 0) => put(back, o, x, y, z, 0, ry), P = (o, x, z, ry = 0) => B(o, x, z, ry, 0.14);
  put(back, K.box(80, 0.14, 2.4, '#c9d0df', 0.02), 36, 0.07, -4.3); for (let i = 0; i < 100; i++) put(back, K.box(0.77, 0.2, 0.16, i % 2 ? C.white : C.ink, 0.02), -2 + i * 0.8, 0.1, -3.05);
  // depot
  B(K.shed(), 4.6, -7); const spare = K.bus({ driver: false, no: '4' }); B(spare, 4.2, -6.4); P(adult({ who: 'driver', skin: 0 }), 10.4, -3.9, 0.3); P(K.stall(), 12.3, -4.6); P(adult({ who: 'father', skin: 2, arms: [[0, 0.15], [0.9, 0.1, 1.2]] }), 13.9, -4, -0.6); P(K.tree(1.05, 2), 15.6, -5.1);
  for (const x of [1, 10, 19, 28, 37]) P(K.pole(9), x, -5.3); P(K.pole(0), 46, -5.3); for (const x of [57]) P(K.pole(0), x, -5.3);
  // Park Gate
  B(K.flats(5, 2, C.wall, C.cobalt, 1), 20.2, -7.4); B(K.flats(5, 2, '#f3d9c9', C.brick, 2), 26.4, -7.8); P(K.tree(0.9, 5), 23.4, -5.2); P(K.stopSign(), 28.8, -3.6);
  P(kid({ arm: [0.15, [2.7, 0.25]], skin: 1 }), 29.7, -3.75, -0.5); P(kid({ girl: false, skin: 2, bag: C.cobalt }), 30.45, -3.95, -0.3); P(kid({ skin: 3, bag: C.green, s: 0.88 }), 31.1, -3.7, -0.4); P(adult({ who: 'mother', skin: 3, arms: [[0.5, 0.3], [0.9, 0.1, 1.2]], phone: 1 }), 32, -4, -0.5); P(K.scooter(C.red), 33.8, -3.9, 0.1); P(K.dog(), 26.5, -3.9, 0.3);
  B(K.wall(8, 1.3, C.wall, C.leaf2), 33.6, -6); P(K.tree(1.15, 7), 35.4, -5.2); B(K.tree(1.2, 8), 31.5, -7.4);
  // flyover
  put(front, K.flyover(15), 47, 0, 0); put(front, K.auto(), 44.5, 3.83, -1.6); put(front, K.scooter(C.red), 49.8, 3.83, -1.4); B(K.flats(5, 2, '#dfe9e0', C.leaf2, 3), 41, -8.2); B(K.flats(5, 2, C.wall, C.brick, 5), 53.5, -8.2); P(K.auto(), 41.3, -3.95, 0);
  // school
  P(K.tree(1.0, 3), 57.6, -5.1); B(K.wall(4.8, 1.3, C.white, C.cobalt), 59.2, -5.7); B(K.gate(), 64, -5.4); B(K.wall(6.5, 1.3, C.white, C.cobalt), 69.7, -5.7); const sh = K.schoolhouse(); sh.scale.setScalar(0.9); B(sh, 65.2, -9); P(adult({ who: 'father', skin: 1 }), 61.2, -4.2, 0.4);
  [[62.6, -4.1, 0.4], [63.3, -4.4, 3.4], [64.2, -4.7, 3.0], [64.9, -4.2, 3.3], [65.6, -4.5, 2.9]].forEach(([x, z, r], i) => P(kid({ girl: i % 2 === 0, skin: i % 4, bag: [C.red, C.cobalt, C.green, C.bus, C.red][i], walk: i ? 0.8 : 0, s: 0.9 + (i % 3) * 0.06, arm: i ? [0.15, 0.15] : [0.15, [2.8, 0.2]] }), x, z, r)); P(K.tree(0.95, 9), 68.8, -4.9);
  return { back, front };
}
const strip = (which) => (N, q) => {
  const { back, front } = street(), g = group(); g.add(back, front); const px = 80 * q;
  return shoot({ root: g, cam: oblique(WORLD.w, WORLD.h, { cx: WORLD.w / 2, cy: WORLD.y0 + WORLD.h / 2 }), W: WORLD.w * px, H: WORLD.h * px, bounds: 42, centre: [36, 0, -2], map: 8192, N, hide: [which === 'back' ? front : back], ground: which === 'back' });
};
const rider = crowd => (N, q) => { const g = group(), px = 120 * q; put(g, K.bus({ crowd }), 0, 0, -1.4); return shoot({ root: g, cam: oblique(11, 5, { cx: 0.6, cy: 1.5 }), W: 11 * px, H: 5 * px, bounds: 7, centre: [0, 0, -1], N }); };
const spot = (make, cam, W, H, bounds, centre, extra) => (N, q) => { const g = group(); make(g); return shoot({ root: g, cam: persp(cam[0], cam[1], cam[2], W / H), W: W * q, H: H * q, bounds, centre, N, ...extra }); };
const R = Math.PI; // the door is on the left of the bus, so scenes at the door turn the world round
export const scenes = {
  'street-back': strip('back'), 'street-front': strip('front'),
  bus: rider(CROWD),
  'bus-empty': rider([]), // for the last moment, when everyone is at school
  start: spot(g => { const w = put(g, group(), 0, 0, 0, 0, R); put(w, K.bus({ door: true }), 0, 0, 0); put(w, adult({ who: 'attendant', arms: [[0, 0.15], [0.75, 0.05, 1.15]], phone: 1 }), 3.5, 0, -2.5, 0, R + 0.75); put(w, adult({ who: 'father', skin: 2, arms: [[0, 0.15], [0.9, 0.1, 1.2]] }), 5.0, 0, -0.9, 0, R - 0.5); put(w, K.dog(), -1.6, 0, -2.2, 0, R); put(w, K.tree(1.35, 4), -2.6, 0, 3.2); }, [[-7.2, 2.7, 11.4], [-0.75, 1.62, 0.3], 29], 1800, 1200, 10, [0, 0, 0]),
  ready: spot(g => { put(g, K.flats(5, 2, '#f3d9c9', C.cobalt, 2), 0, 0, -2.2); put(g, K.box(1.6, 0.2, 0.9, '#c9d0df', 0.03), 1.2, 0.1, -0.6); put(g, K.box(1.6, 0.4, 0.5, '#c9d0df', 0.03), 1.2, 0.2, -0.85); put(g, kid({ seated: true, arm: [[1.1, -0.1], [1.1, -0.1]], skin: 3 }), 1.1, 0.3, -0.5, 0, -0.15); put(g, K.box(0.34, 0.42, 0.2, C.red, 0.08), 1.75, 0.4, -0.4, -0.15, -0.3); put(g, K.cyl(0.07, 0.07, 0.26, C.cobalt), 2.15, 0.13, 0.05); put(g, K.cyl(0.045, 0.045, 0.06, C.white), 2.15, 0.29, 0.05); put(g, adult({ who: 'mother', skin: 3, arms: [[0.2, 0.2], [0.85, 0.05, 1.15]], phone: 1 }), 0.0, 0, 0.2, 0, 0.25); put(g, K.scooter(C.green), -1.95, 0, 0.2, 0, 0.3); put(g, K.tree(0.9, 6), 3.0, 0, -1.6); }, [[1.6, 2.6, 11], [0.35, 2.0, -0.8], 30], 1500, 1200, 8, [0, 0, 0]),
  board: spot(g => { const w = put(g, group(), 0, 0, 0, 0, R); put(w, K.bus({ door: true, crowd: [[5, -1], [4, -1, { girl: false }], [2, -1], [1, 1]] }), 0, 0, 0); put(w, adult({ who: 'attendant', arms: [[0, 0.15], [0.85, 0.05, 1.1]], phone: 1 }), 3.5, 0, -1.95, 0, R + 0.95); put(w, kid({ arm: [0.15, [1.5, 0.05]], card: true, skin: 1 }), 2.25, 0, -2.15, 0, 1.45); put(w, kid({ girl: false, skin: 2, bag: C.cobalt }), 1.35, 0, -2.2, 0, 1.7); put(w, kid({ skin: 3, bag: C.green, s: 0.88 }), 0.6, 0, -2.3, 0, 2.2); }, [[-2.9, 2.0, 8.6], [-1.9, 1.4, 1.0], 27], 1800, 1200, 8, [0, 0, 0]),
  lost: spot(g => { put(g, K.flyover(15), 0, 0, 0); put(g, K.bus({ crowd: CROWD }), 0.2, 0, -1.2); put(g, K.auto(), -5.8, 0, 1.6, 0, R); put(g, K.tree(1.1, 3), 7.6, 0, -5.5); put(g, K.tree(1.2, 6), -6.5, 0, -5.5); }, [[9.5, 3.2, 17], [0.35, 1.9, 0], 31], 1800, 1000, 14, [0, 0, 0]),
  end: spot(g => { const w = put(g, group(), 0, 0, 0, 0, R); put(w, K.bus({ roof: false, door: true, driver: false, crowd: [[1, -1, { asleep: true, skin: 1, look: 0, girl: true, turn: 2.75, z: 0.6 }]] }), 0, 0, 0); put(w, K.box(0.34, 0.4, 0.2, C.red, 0.08), -2.35, 1.3, 0.1, 0, 0.6); put(w, adult({ who: 'attendant', arms: [[0, 0.15], [0.85, 0.05, 1.1]], phone: 1 }), 2.85, 0, -2.1, 0, R - 0.75); [[4.6, -2.5, 1.5], [5.5, -2.9, 1.2]].forEach(([x, z, r], i) => put(w, kid({ girl: i !== 1, skin: i + 2, walk: 0.8, bag: [C.green, C.cobalt][i] }), x, 0, z, 0, r)); }, [[3.4, 7.2, 12.4], [-0.75, 1.0, 0.2], 29], 1800, 1200, 9, [0, 0, 0]),
  kit: spot(g => { const p = put(g, group(), -1.15, 1.0, 0, -0.2, 0.28); put(p, K.slab(1.0, 2.0, 0.1, 0.14, C.ink), 0, 0, 0); put(p, K.slab(0.9, 1.88, 0.02, 0.1, C.white), 0, 0, 0.05); put(p, K.slab(0.9, 0.42, 0.02, 0.1, C.cobalt), 0, 0.73, 0.056); put(p, K.sign('7', 0.34, { color: '#ffffff', pad: 0.02 }), -0.28, 0.72, 0.07); for (let i = 0; i < 4; i++) { put(p, K.slab(0.5, 0.07, 0.015, 0.03, '#b9c2d6'), -0.1, 0.33 - i * 0.24, 0.06); const d = K.cyl(0.07, 0.07, 0.015, i < 3 ? '#58a873' : '#dfe5f0', 24); put(p, d, 0.31, 0.33 - i * 0.24, 0.062, R / 2); } put(p, K.slab(0.76, 0.26, 0.03, 0.08, C.bus), 0, -0.72, 0.062); put(g, K.box(0.7, 0.16, 0.45, C.dark, 0.06), -1.15, 0.08, 0.02, 0, 0.28);
    const t = put(g, group(), 0.95, 0.0, 0, 0, -0.35); put(t, K.box(1.5, 0.5, 1.05, '#2b3146', 0.07), 0, 0.27, 0); put(t, K.sign('GPS', 0.24, { color: '#ffffff' }), -0.2, 0.28, 0.53); for (const [x, c] of [[0.42, '#58c27d'], [0.55, C.bus]]) put(t, K.ball(0.035, c), x, 0.28, 0.525); put(t, K.cyl(0.05, 0.06, 0.9, '#20242f'), 0.55, 0.9, -0.3, 0, 0, -0.12); for (let i = 0; i < 5; i++) put(t, K.box(0.9, 0.03, 0.05, '#3b4360', 0.01), -0.15, 0.53, -0.25 + i * 0.13); for (const x of [-0.86, 0.86]) put(t, K.box(0.24, 0.06, 0.7, C.grey, 0.02), x, 0.05, 0);
    const b = put(g, group(), 0.75, 0, 1.15, 0, -0.1); put(b, K.box(0.62, 0.2, 0.62, C.bus, 0.06), 0, 0.1, 0); put(b, K.cyl(0.2, 0.22, 0.16, C.red, 36), 0, 0.27, 0); g.add(new K.T.Mesh(new K.T.TubeGeometry(new K.T.CatmullRomCurve3([[1.05, 0.1, 1.1], [1.6, 0.03, 1.2], [2.0, 0.03, 0.7], [1.75, 0.15, 0.1]].map(p => new K.T.Vector3(...p))), 40, 0.028, 8), K.mat('#20242f'))); }, [[0.2, 2.6, 6.6], [0.0, 0.85, 0.1], 25], 1500, 1000, 4, [0, 0, 0]),
  away: spot(g => { put(g, K.bus({ crowd: [[0, 1, { turn: -1.4, z: 0.4, look: 0, arm: [[2.9, 0.35], 0.15] }], [0, -1, { turn: -1.75, z: 0.45, girl: false, look: 0, arm: [0.15, [2.9, 0.35]] }], [2, 1], [4, 1]] }), 0, 0, 0); }, [[-11.5, 3.0, 8.2], [0, 1.45, 0], 25], 1800, 1200, 8, [0, 0, 0]),
};

// The three plates of the how-it-works drawing: one isometric camera, so the pictures stack.
function iso() { const c = new K.T.OrthographicCamera(-10.5, 10.5, 7.5, -7.5, 1, 200); c.position.set(20, 16.5, 20); c.lookAt(0, 0.9, 0); c.updateMatrixWorld(); c.updateProjectionMatrix(); return c; }
const plate = make => (N, q) => { const g = group(); make(g); return shoot({ root: g, cam: iso(), W: 1400 * q, H: 1000 * q, bounds: 12, centre: [0, 0, 0], N, ground: false }); };
const base = (g, c) => put(g, K.box(12, 0.6, 8, c, 0.3), 0, -0.3, 0);
const tracker = () => { const t = group(); put(t, K.box(1.5, 0.5, 1.05, '#2b3146', 0.07), 0, 0.27, 0); put(t, K.sign('GPS', 0.24, { color: '#ffffff' }), -0.2, 0.28, 0.53); for (const [x, c] of [[0.42, '#58c27d'], [0.55, C.bus]]) put(t, K.ball(0.035, c), x, 0.28, 0.525); put(t, K.cyl(0.05, 0.06, 0.9, '#20242f'), 0.55, 0.9, -0.3, 0, 0, -0.12); return t; };
const plates = {
  'plate-bus': plate(g => { base(g, '#eef1f6'); put(g, K.box(12, 0.05, 3.2, '#d3d9e4', 0.02), 0, 0.02, 0.9); for (let i = 0; i < 7; i++) put(g, K.box(0.8, 0.06, 0.14, C.white, 0.02), -5.2 + i * 1.75, 0.04, 0.9);
    put(g, K.bus({ door: true }), -0.6, 0.05, 0.9); put(g, adult({ who: 'attendant', arms: [[0, 0.15], [0.75, 0.05, 1.15]], phone: 1 }), 4.4, 0, -1.6, 0, 0.9);
    const t = put(g, tracker(), 3.0, 0, 3.3, 0, 0.35); t.scale.setScalar(1.05); put(g, K.tree(0.8, 4), 4.6, 0, -3.0); put(g, K.tree(0.7, 6), -4.8, 0, -3.0); }),
  'plate-core': plate(g => { base(g, '#161d3b'); for (let i = -4; i <= 4; i++) { put(g, K.box(0.03, 0.03, 7.6, '#2b3561', 0.01), i * 1.4, 0.01, 0); if (Math.abs(i) < 3) put(g, K.box(11.6, 0.03, 0.03, '#2b3561', 0.01), 0, 0.01, i * 1.4); }
    const pts = [[-5, 2.6], [-1.6, 2.6], [-1.6, -0.2], [2.4, -0.2], [2.4, -2.6], [5, -2.6]];
    for (let i = 1; i < pts.length; i++) { const [a, b] = [pts[i - 1], pts[i]], w = Math.abs(b[0] - a[0]) + 0.2, d = Math.abs(b[1] - a[1]) + 0.2; put(g, K.box(w, 0.08, d, C.bus, 0.04), (a[0] + b[0]) / 2, 0.05, (a[1] + b[1]) / 2); }
    for (const [x, z] of [pts[0], pts[2], pts[3], pts[5]]) { put(g, K.cyl(0.42, 0.42, 0.16, C.bus, 36), x, 0.1, z); put(g, K.cyl(0.2, 0.2, 0.2, C.white, 28), x, 0.12, z); }
    put(g, K.box(1.3, 0.55, 0.7, C.bus, 0.12), 0.4, 0.33, -0.2); put(g, K.box(1.0, 0.22, 0.72, '#cfe1ff', 0.04), 0.35, 0.46, -0.2); }),
  'plate-people': plate(g => { base(g, '#eef1f6'); const f = put(g, K.flats(5, 2, '#f3d9c9', C.cobalt, 2), -3.0, 0, -1.9); f.scale.setScalar(0.62);
    put(g, adult({ who: 'mother', skin: 3, arms: [[0.2, 0.2], [0.85, 0.05, 1.15]], phone: 1 }), -1.2, 0, 1.4, 0, 0.6); put(g, kid({ skin: 1, arm: [0.15, 0.15], bag: C.red }), -2.2, 0, 1.9, 0, 0.6);
    const sh = put(g, K.schoolhouse(), 2.9, 0, -2.0); sh.scale.setScalar(0.42); put(g, adult({ who: 'father', skin: 1 }), 2.6, 0, 1.2, 0, 0.4); put(g, K.tree(0.8, 3), 5.0, 0, 2.6); put(g, K.stopSign(), 0.6, 0, 2.8); }),
};
Object.assign(scenes, plates);
