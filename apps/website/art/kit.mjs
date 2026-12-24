// The Traqbus model world: one school bus, its people and the Park Gate route, built from simple
// solids. Units are metres. +x is the direction of travel, +y up, +z toward the viewer.
import * as T from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { mergeVertices } from 'three/addons/utils/BufferGeometryUtils.js';

export const C = { bus: '#f7a600', busDark: '#d98a00', cobalt: '#1d3f94', ink: '#17213f', white: '#f4f5f8', wall: '#e9edf5', grey: '#aab2c4', dark: '#3a4360',
  red: '#c8392b', leaf: '#4f8a56', leaf2: '#3f7549', trunk: '#7a5a44', navy: '#23305c', skin: ['#8d5a3b', '#a96f4a', '#74472e', '#b98058'], hair: '#1b1614', glass: '#2c3a63', green: '#3f8a5b', brick: '#c0705a', sky: '#9fb6e6', sand: '#d8c7a6' };
const mats = new Map();
export const mat = (color, roughness = 0.72) => { const k = color + roughness; if (!mats.has(k)) mats.set(k, new T.MeshStandardMaterial({ color, roughness })); return mats.get(k); };
const mesh = (g, c, rough) => { const m = new T.Mesh(g, typeof c === 'string' ? mat(c, rough) : c); m.castShadow = m.receiveShadow = true; return m; };
export const put = (p, o, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0) => { o.position.set(x, y, z); o.rotation.set(rx, ry, rz); p.add(o); return o; };
export const box = (w, h, d, c, r = 0.05) => mesh(new RoundedBoxGeometry(w, h, d, 3, Math.min(r, w / 2.01, h / 2.01, d / 2.01)), c);
export const cyl = (a, b, h, c, n = 28) => mesh(new T.CylinderGeometry(a, b, h, n), c);
export const ball = (r, c) => mesh(new T.SphereGeometry(r, 28, 20), c);
export const cap = (r, l, c) => mesh(new T.CapsuleGeometry(r, l, 6, 18), c);
const rod = (p, a, b, r, c) => { const A = new T.Vector3(...a), B = new T.Vector3(...b), d = B.clone().sub(A); const m = mesh(new T.CylinderGeometry(r, r, d.length(), 10), c); m.position.copy(A).addScaledVector(d, 0.5); m.quaternion.setFromUnitVectors(new T.Vector3(0, 1, 0), d.normalize()); p.add(m); return m; };
export const group = () => new T.Group();

// Painted lettering: text on a plane, transparent around the letters or on its own board colour.
export function sign(text, h, { color = C.ink, bg = null, font = '600', family = 'Anek', pad = 0.25, deva = false } = {}) {
  const px = 220, c = document.createElement('canvas'), x = c.getContext('2d'), f = `${font} ${px}px ${deva ? 'AnekDeva' : family}`;
  x.font = f; const w = Math.ceil(x.measureText(text).width + px * pad * 2); c.width = w; c.height = Math.round(px * 1.3);
  if (bg) { x.fillStyle = bg; x.fillRect(0, 0, c.width, c.height); }
  x.font = f; x.fillStyle = color; x.textBaseline = 'middle'; x.fillText(text, px * pad, c.height * (deva ? 0.56 : 0.54));
  const t = new T.CanvasTexture(c); t.colorSpace = T.SRGBColorSpace; t.anisotropy = 8;
  const m = new T.Mesh(new T.PlaneGeometry(h * w / c.height, h), new T.MeshStandardMaterial({ map: t, transparent: !bg, roughness: 0.75, polygonOffset: true, polygonOffsetFactor: -2 }));
  m.receiveShadow = true; m.userData.w = h * w / c.height; return m;
}

export function kid({ girl = true, skin = 1, arm = [0.15, 0.15], bag = C.red, s = 1, walk = 0, seated = false, asleep = false, card = false, house = C.cobalt, legs = true, look = 0 } = {}) {
  const g = group(), sk = C.skin[skin], b = group(); g.add(b);
  const hipY = seated ? 0.12 : 0.5;
  if (!(seated && !legs)) for (const k of [-1, 1]) {
    const leg = group(); put(b, leg, k * 0.085, hipY, 0, seated ? -1.45 : walk * k * 0.45);
    put(leg, cyl(0.048, 0.042, 0.3, sk), 0, -0.2, 0); put(leg, cyl(0.05, 0.05, 0.14, C.white), 0, -0.36, 0); put(leg, box(0.11, 0.085, 0.2, C.ink, 0.04), 0, -0.45, 0.035);
  }
  put(b, girl ? cyl(0.15, 0.24, 0.27, C.navy) : box(0.31, 0.24, 0.23, C.navy, 0.07), 0, hipY + 0.03, 0);
  put(b, cyl(0.125, 0.165, 0.42, C.white), 0, hipY + 0.33, 0); put(b, ball(0.13, C.white), 0, hipY + 0.52, 0).scale.set(1.15, 0.6, 0.95);
  put(b, box(0.055, 0.25, 0.03, house, 0.012), 0, hipY + 0.39, 0.15, -0.08);
  for (const k of [-1, 1]) { const a = group(); put(b, a, k * 0.155, hipY + 0.5, 0, -(Array.isArray(arm[(k + 1) / 2]) ? arm[(k + 1) / 2][0] : 0), 0, k * (Array.isArray(arm[(k + 1) / 2]) ? arm[(k + 1) / 2][1] : arm[(k + 1) / 2]));
    put(a, cyl(0.055, 0.068, 0.17, C.white), 0, -0.07, 0); put(a, cap(0.04, 0.2, sk), 0, -0.24, 0); if (card && k === 1) put(a, box(0.15, 0.2, 0.015, C.white, 0.01), 0, -0.44, 0.03), put(a, box(0.08, 0.08, 0.02, C.ink, 0.004), 0, -0.45, 0.033); }
  if (bag && !seated) { put(b, box(0.33, 0.4, 0.17, bag, 0.07), 0, hipY + 0.32, -0.21); put(b, box(0.22, 0.17, 0.08, bag, 0.04), 0, hipY + 0.24, -0.31); for (const k of [-1, 1]) put(b, box(0.035, 0.34, 0.03, bag, 0.012), k * 0.1, hipY + 0.4, 0.135, -0.1); }
  const h = group(); put(b, h, 0, hipY + 0.73, 0, asleep ? 0.35 : 0, look, asleep ? 0.5 : 0); put(b, cyl(0.05, 0.055, 0.12, sk), 0, hipY + 0.58, 0);
  face(h, sk, 0.17, asleep);
  const hc = mesh(new T.SphereGeometry(0.184, 28, 18, 0, 7, 0, 1.72), C.hair); put(h, hc, 0, 0.018, -0.022, -0.42);
  if (girl) for (const k of [-1, 1]) { // two plaits looped up and tied with red ribbon
    put(h, mesh(new T.TorusGeometry(0.062, 0.03, 10, 22), C.hair), k * 0.185, -0.09, -0.03, 0, 1.2 * k, 0); const r = group(); put(h, r, k * 0.2, -0.02, -0.01);
    for (const q of [-1, 1]) put(r, ball(0.042, C.red), q * 0.035, 0.008, 0.012).scale.set(1.15, 0.8, 0.55); }
  g.scale.setScalar(s); g.userData.body = b; return g;
}
function face(h, sk, r, asleep) {
  put(h, ball(r, sk)).scale.set(0.96, 1.06, 0.98);
  for (const k of [-1, 1]) { if (asleep) put(h, box(0.05, 0.01, 0.01, C.hair, 0.004), k * 0.062, 0.0, r * 0.95); else put(h, ball(r * 0.115, C.hair), k * r * 0.37, r * 0.06, r * 0.9);
    put(h, ball(r * 0.2, sk), k * r * 0.95, -r * 0.05, 0); }
  put(h, ball(r * 0.13, sk), 0, -r * 0.14, r * 0.98);
  const m = mesh(new T.TorusGeometry(r * 0.27, r * 0.035, 6, 14, Math.PI * 0.8), '#5a2b22'); put(h, m, 0, -r * 0.32, r * 0.86, 0.25, 0, Math.PI * 1.1);
}
export function adult({ who = 'attendant', skin = 1, arms = [[0, 0.15], [0, 0.15]], phone = 0, s = 1 } = {}) {
  const g = group(), sk = C.skin[skin], woman = who !== 'driver' && who !== 'father';
  const top = { attendant: C.green, mother: '#b8446a', driver: '#b89b6a', father: C.sky }[who], low = woman ? C.white : who === 'driver' ? '#8d7550' : C.dark;
  for (const k of [-1, 1]) { put(g, cyl(0.085, 0.07, 0.75, low), k * 0.1, 0.45, 0); put(g, box(0.12, 0.08, 0.26, C.ink, 0.04), k * 0.1, 0.04, 0.05); }
  if (woman) { put(g, cyl(0.17, 0.27, 0.72, top), 0, 0.82, 0); put(g, cyl(0.15, 0.18, 0.38, top), 0, 1.22, 0); } else put(g, cyl(0.2, 0.19, 0.66, top), 0, 1.1, 0);
  put(g, ball(0.18, top), 0, 1.42, 0).scale.set(1.2, 0.55, 0.9);
  if (woman) { const d = who === 'attendant' ? C.bus : C.white; put(g, mesh(new T.TorusGeometry(0.15, 0.045, 10, 26), d), 0, 1.46, 0.02, 1.25); put(g, box(0.11, 0.75, 0.035, d, 0.015), 0.12, 1.08, 0.2, -0.1, 0, 0.04); }
  for (const i of [0, 1]) { const k = i ? 1 : -1, a = group(); put(g, a, k * 0.215, 1.4, 0, -arms[i][0], 0, k * arms[i][1]); put(a, cyl(0.065, 0.075, 0.26, top), 0, -0.1, 0);
    const e = group(); put(a, e, 0, -0.25, 0, -(arms[i][2] ?? 0)); put(e, cap(0.048, 0.26, sk), 0, -0.13, 0); if (phone === k) put(e, box(0.13, 0.24, 0.025, C.ink, 0.02), 0, -0.36, 0.03), put(e, box(0.11, 0.2, 0.01, '#dce6ff', 0.005), 0, -0.36, 0.046); }
  const h = group(); put(g, h, 0, 1.7, 0); put(g, cyl(0.06, 0.07, 0.14, sk), 0, 1.52, 0); face(h, sk, 0.165);
  put(h, mesh(new T.SphereGeometry(0.18, 28, 18, 0, 7, 0, woman ? 1.75 : 1.5), C.hair), 0, 0.016, -0.02, -0.4);
  if (woman) { put(h, ball(0.09, C.hair), 0, 0.02, -0.2); put(h, ball(0.014, C.red), 0, 0.075, 0.158); } else { put(h, box(0.15, 0.035, 0.05, C.hair, 0.016), 0, -0.055, 0.155); }
  g.scale.setScalar(s); return g;
}
export function dog(c = '#b98a5a') {
  const g = group(); for (const p of [[-0.36, 0.05, 0.28], [0.3, 0.04, 0.32], [0.02, 0.04, 0.32]]) put(g, ball(0.045, c), ...p); put(g, cap(0.13, 0.38, c), 0, 0.14, 0, 0, 0, Math.PI / 2); put(g, ball(0.12, c), 0.34, 0.13, 0.1); put(g, cap(0.05, 0.09, c), 0.43, 0.09, 0.14, 0, 0.5, Math.PI / 2); put(g, ball(0.03, C.ink), 0.5, 0.1, 0.18);
  for (const k of [-1, 1]) put(g, cyl(0.005, 0.045, 0.12, '#8f673f', 12), 0.31, 0.24, 0.1 + k * 0.07); rod(g, [-0.3, 0.12, 0], [-0.36, 0.05, 0.28], 0.03, c); rod(g, [0.15, 0.05, 0.1], [0.3, 0.04, 0.32], 0.035, c); rod(g, [-0.12, 0.05, 0.1], [0.02, 0.04, 0.32], 0.035, c); return g;
}

const pane = new T.MeshStandardMaterial({ color: C.glass, roughness: 0.1, transparent: true, opacity: 0.42 });
// roof: false shows the seats. door: folded open. crowd: which seats have a child at the window.
export function bus({ roof = true, crowd = [], door = false, driver = true, seats = true, no = '7' } = {}) {
  const L = 7.6, W = 2.3, g = group(), y0 = 0.5, sill = 1.72, top = 2.62, t = 0.1, Y = C.bus;
  put(g, box(L, 0.14, W, C.dark, 0.04), 0, y0 + 0.05, 0);
  const x0 = -L / 2, doorAt = L / 2 - 0.95, doorW = 0.95;
  put(g, box(L, sill - y0, t, Y, 0.045), 0, (sill + y0) / 2, W / 2 - t / 2);
  put(g, box(L - 0.95 - doorW / 2, sill - y0, t, Y, 0.045), (x0 + doorAt - doorW / 2) / 2, (sill + y0) / 2, -W / 2 + t / 2);
  put(g, box(0.95 - doorW / 2, sill - y0, t, Y, 0.045), L / 2 - (0.95 - doorW / 2) / 2, (sill + y0) / 2, -W / 2 + t / 2);
  for (const k of [-1, 1]) put(g, box(t * 1.6, sill - y0 + (k < 0 ? 0.04 : -0.28), W, Y, 0.07), k * (L / 2 - t * 0.6), (sill + y0) / 2 - (k < 0 ? -0.02 : 0.14), 0);
  // a cobalt band and a thin white one, as painted on the body
  for (const k of [-1, 1]) for (const [h, y, c] of [[0.15, 1.5, C.cobalt], [0.035, 1.37, C.white]]) { if (k > 0) put(g, box(L - 0.1, h, 0.02, c, 0.006), 0, y, W / 2 + 0.002); else { put(g, box(doorAt - doorW / 2 - x0 - 0.06, h, 0.02, c, 0.006), (x0 + doorAt - doorW / 2) / 2, y, -W / 2 - 0.002); put(g, box(0.95 - doorW / 2 - 0.08, h, 0.02, c, 0.006), L / 2 - (0.95 - doorW / 2) / 2, y, -W / 2 - 0.002); } }
  const posts = [-3.72, -2.72, -1.72, -0.72, 0.28, 1.28, 2.35, 3.3];
  for (const k of [-1, 1]) {
    posts.forEach(x => put(g, box(0.13, top - sill + 0.1, t, Y, 0.03), x, (top + sill) / 2, k * (W / 2 - t / 2)));
    for (let i = 0; i < 6; i++) { if (k < 0 && i === 5) continue; const a = posts[i], b = posts[i + 1]; for (const y of [1.93, 2.1]) rod(g, [a, y, k * (W / 2 - 0.03)], [b, y, k * (W / 2 - 0.03)], 0.016, C.white); put(g, box(b - a, 0.06, 0.06, C.dark, 0.02), (a + b) / 2, sill + 0.01, k * (W / 2 - 0.05)); }
    for (const x of [-2.35, 1.6]) if (!(k < 0 && false)) { const a = cyl(0.56, 0.56, 0.05, C.ink, 40); put(g, a, x, 0.5, k * (W / 2 + 0.005), Math.PI / 2); put(g, cyl(0.47, 0.47, 0.26, '#20242f', 40), x, 0.47, k * (W / 2 - 0.08), Math.PI / 2); put(g, cyl(0.25, 0.25, 0.28, C.white, 30), x, 0.47, k * (W / 2 - 0.08), Math.PI / 2); put(g, cyl(0.09, 0.09, 0.3, C.grey, 20), x, 0.47, k * (W / 2 - 0.08), Math.PI / 2); for (let q = 0; q < 6; q++) put(g, cyl(0.022, 0.022, 0.3, C.dark, 8), x + Math.cos(q * 1.047) * 0.16, 0.47 + Math.sin(q * 1.047) * 0.16, k * (W / 2 - 0.075), Math.PI / 2); }
  }
  // front
  put(g, box(0.06, 0.95, W - 0.26, pane, 0.03), L / 2 - 0.06, 2.06, 0, 0, 0, 0.05); for (const z of [-1, 1]) put(g, box(0.13, 1.1, 0.12, Y, 0.04), L / 2 - 0.06, 2.1, z * (W / 2 - 0.06), 0, 0, 0.05);
  put(g, box(0.05, 0.9, 0.05, C.dark, 0.02), L / 2 - 0.02, 2.06, 0, 0, 0, 0.05);
  put(g, box(0.2, 0.3, W + 0.04, C.ink, 0.07), L / 2 + 0.02, 0.62, 0); put(g, box(0.05, 0.3, 1.1, C.ink, 0.03), L / 2 + 0.015, 1.08, 0); for (let i = 0; i < 4; i++) put(g, box(0.06, 0.025, 1.0, C.grey, 0.01), L / 2 + 0.02, 0.98 + i * 0.068, 0);
  for (const z of [-1, 1]) { put(g, cyl(0.14, 0.14, 0.08, C.white), L / 2 + 0.02, 1.08, z * 0.83, 0, 0, Math.PI / 2); put(g, cyl(0.07, 0.07, 0.07, C.red), L / 2 + 0.02, 1.36, z * 0.88, 0, 0, Math.PI / 2); rod(g, [L / 2 - 0.1, 2.5, z * W / 2], [L / 2 + 0.28, 2.35, z * (W / 2 + 0.2)], 0.022, C.ink); put(g, box(0.07, 0.42, 0.2, C.ink, 0.03), L / 2 + 0.3, 2.14, z * (W / 2 + 0.2)); rod(g, [L / 2 + 0.05, 1.62, z * 0.25], [L / 2 + 0.015, 2.1, z * 0.62], 0.012, C.ink); }
  put(g, sign(no, 0.4, { bg: '#ffffff', pad: 0.32 }), L / 2 - 0.0, 1.86, -0.66, 0, Math.PI / 2, 0);
  // back
  put(g, box(0.04, 0.72, W - 0.5, pane, 0.015), x0 + 0.02, 2.12, 0); for (const z of [-1, 1]) { put(g, box(0.16, top - sill + 0.1, 0.3, Y, 0.04), x0 + 0.08, 2.17, z * (W / 2 - 0.15)); put(g, box(0.06, 0.3, 0.14, C.red, 0.03), x0 - 0.02, 1.16, z * 0.95); }
  put(g, box(0.14, 0.2, W, C.ink, 0.05), x0 - 0.02, 0.6, 0); put(g, sign('SCHOOL BUS', 0.3), x0 - 0.045, 1.52, 0.0, 0, -Math.PI / 2); const lim = cyl(0.2, 0.2, 0.02, C.white); put(g, lim, x0 - 0.03, 1.03, 0.5, 0, 0, Math.PI / 2); put(g, mesh(new T.TorusGeometry(0.19, 0.03, 10, 40), C.red), x0 - 0.045, 1.03, 0.5, 0, Math.PI / 2); put(g, sign('40', 0.24, { pad: 0.02 }), x0 - 0.045, 1.03, 0.5, 0, -Math.PI / 2);
  // painted sides, in both scripts
  const s1 = sign('SCHOOL BUS', 0.37), s2 = sign('स्कूल बस', 0.43, { deva: true }); put(g, s1, -0.98, 1.04, W / 2 + 0.006); put(g, s2, 0.58, 0.99, W / 2 + 0.006);
  put(g, sign('SCHOOL BUS', 0.37), 0.23, 1.04, -W / 2 - 0.006, 0, Math.PI); put(g, sign('स्कूल बस', 0.43, { deva: true }), -1.33, 0.99, -W / 2 - 0.006, 0, Math.PI);
  const num = cyl(0.25, 0.25, 0.015, C.white, 40); put(g, num, 2.85, 1.06, W / 2 + 0.006, Math.PI / 2); put(g, sign(no, 0.36, { pad: 0.02 }), 2.85, 1.06, W / 2 + 0.02);
  if (roof) {
    put(g, box(L, 0.3, W, Y, 0.13), 0, top + 0.13, 0); put(g, box(L - 0.5, 0.06, W - 0.42, C.white, 0.03), -0.05, top + 0.28, 0); put(g, box(0.8, 0.1, 0.8, C.wall, 0.04), -1.6, top + 0.34, 0); for (const x of [-2.9, 0.4, 1.5]) put(g, box(0.05, 0.05, W - 0.5, C.grey, 0.02), x, top + 0.32, 0);
    put(g, box(0.1, 0.27, 1.5, C.white, 0.03), L / 2 - 0.0, top + 0.16, 0); put(g, sign('SCHOOL BUS', 0.25, {}), L / 2 + 0.056, top + 0.16, 0, 0, Math.PI / 2);
  } else for (const k of [-1, 1]) put(g, box(L, 0.1, 0.12, Y, 0.04), 0, top + 0.04, k * (W / 2 - 0.06)), put(g, box(0.12, 0.1, W, Y, 0.04), k * (L / 2 - 0.06), top + 0.04, 0);
  const rows = [-3.2, -2.35, -1.5, -0.65, 0.2, 1.05];
  if (seats) { put(g, box(L - 0.2, 0.04, W - 0.2, '#8f98ad', 0.01), 0, y0 + 0.16, 0); for (const x of rows) for (const z of [-0.66, 0.66]) { put(g, box(0.48, 0.13, 0.82, C.cobalt, 0.05), x, 1.02, z); put(g, box(0.13, 0.72, 0.82, C.cobalt, 0.05), x - 0.27, 1.32, z, 0, 0, 0.1); put(g, box(0.4, 0.35, 0.1, C.grey, 0.02), x, 0.82, z); } }
  for (const [r, side, o = {}] of crowd) { const k = kid({ seated: true, legs: false, look: side * -0.85, bag: null, skin: (r * 2 + (side > 0 ? 1 : 0)) % 4, girl: (r + (side > 0 ? 1 : 0)) % 2 === 0, ...o }); put(g, k, rows[r], 1.16, side * (o.z ?? 0.68), 0, o.turn ?? Math.PI / 2, o.lean ?? 0); }
  if (driver) { const d = adult({ who: 'driver', skin: 0, arms: [[1.2, 0.1, 0.3], [1.2, 0.1, 0.3]] }); put(g, d, 2.75, 0.38, 0.55, 0, Math.PI / 2); put(g, mesh(new T.TorusGeometry(0.24, 0.028, 10, 30), C.ink), 3.3, 1.75, 0.55, 0, Math.PI / 2 - 0.5); }
  if (door) { put(g, box(0.42, 1.95, 0.05, Y, 0.02), doorAt - doorW / 2 - 0.02, 1.6, -W / 2 - 0.2, 0, 1.2); put(g, box(0.06, 0.9, 0.28, mat(C.glass, 0.2), 0.02), doorAt - doorW / 2 - 0.02, 2.0, -W / 2 - 0.2, 0, -0.37); put(g, box(doorW, 0.1, 0.4, C.grey, 0.03), doorAt, 0.36, -W / 2 + 0.08); put(g, box(doorW, 0.1, 0.35, C.grey, 0.03), doorAt, 0.62, -W / 2 + 0.35); rod(g, [doorAt + doorW / 2 - 0.03, 0.75, -W / 2 - 0.03], [doorAt + doorW / 2 - 0.03, 2.2, -W / 2 - 0.03], 0.025, C.white); }
  else { put(g, box(doorW - 0.05, 2.0, 0.06, Y, 0.03), doorAt, 1.56, -W / 2 + 0.05); put(g, box(doorW - 0.3, 0.85, 0.07, mat(C.glass, 0.15), 0.03), doorAt, 2.0, -W / 2 + 0.045); }
  return g;
}

export function tree(s = 1, seed = 1) { const g = group(), r = i => { const v = Math.sin(seed * 91.7 + i * 47.3) * 43758.5; return v - Math.floor(v); };
  rod(g, [0, 0, 0], [0.08, 1.5, 0], 0.11, C.trunk); rod(g, [0.05, 1.1, 0], [0.6, 2.1, 0.1], 0.06, C.trunk); rod(g, [0.05, 1.2, 0], [-0.5, 2.1, -0.1], 0.06, C.trunk);
  for (let i = 0; i < 9; i++) { const a = i * 2.4, q = i ? 0.75 : 0, ico = new T.IcosahedronGeometry(0.62 + r(i) * 0.3, 14), m = mesh((ico.deleteAttribute('uv'), ico.deleteAttribute('normal'), mergeVertices(ico, 1e-3)), i % 2 ? C.leaf : C.leaf2), p = m.geometry.attributes.position; for (let j = 0; j < p.count; j++) { const v = new T.Vector3().fromBufferAttribute(p, j), n = 1 + 0.1 * Math.sin(v.x * 8 + i) * Math.sin(v.y * 9 + i) * Math.sin(v.z * 8) + 0.05 * Math.sin(v.x * 17 + i) * Math.sin(v.z * 19 + v.y * 15); p.setXYZ(j, v.x * n, v.y * n * 0.85, v.z * n); } m.geometry.computeVertexNormals(); put(g, m, Math.cos(a) * q, 2.25 + r(i + 20) * 0.8, Math.sin(a) * q * 0.8); }
  g.scale.setScalar(s); return g; }
// Flats: balconies with grilles, washing, and the black water tanks on every roof.
export function flats(w = 5, floors = 3, wall = C.wall, accent = C.cobalt, seed = 1) { const g = group(), H = 1.5, d = 2.4, n = Math.round(w / 1.65); put(g, box(w, floors * H + 0.2, d, wall, 0.05), 0, (floors * H + 0.2) / 2, 0); put(g, box(w + 0.16, 0.16, d + 0.16, accent, 0.04), 0, floors * H + 0.24, 0);
  for (let f = 0; f < floors; f++) for (let i = 0; i < n; i++) { const x = (i - (n - 1) / 2) * 1.65, y = f * H + 0.2, k = (f * 3 + i * 5 + seed) % 4; put(g, box(0.72, 0.85, 0.08, mat(C.glass, 0.3), 0.02), x, y + 0.68, d / 2); put(g, box(0.86, 0.07, 0.16, C.white, 0.02), x, y + 1.16, d / 2 + 0.05);
    if (f > 0 && k !== 1) { put(g, box(1.25, 0.09, 0.55, accent, 0.02), x, y + 0.06, d / 2 + 0.27); for (let q = 0; q <= 8; q++) rod(g, [x - 0.58 + q * 0.145, y + 0.1, d / 2 + 0.5], [x - 0.58 + q * 0.145, y + 0.5, d / 2 + 0.5], 0.012, C.dark); rod(g, [x - 0.6, y + 0.5, d / 2 + 0.5], [x + 0.6, y + 0.5, d / 2 + 0.5], 0.02, C.dark);
      if (k === 2) [C.red, C.white, C.bus].forEach((c, q) => put(g, box(0.3, 0.42, 0.03, c, 0.01), x - 0.38 + q * 0.36, y + 0.3, d / 2 + 0.55)); if (k === 0) { put(g, cyl(0.1, 0.07, 0.15, C.brick), x + 0.4, y + 0.18, d / 2 + 0.36); put(g, ball(0.16, C.leaf), x + 0.4, y + 0.36, d / 2 + 0.36); } } }
  const y = floors * H + 0.3; for (const x of [-w * 0.28, w * 0.2]) { const t = group(); put(g, t, x, y, -0.2); for (const a of [-0.28, 0.28]) put(t, box(0.1, 0.3, 0.7, C.grey, 0.02), a, 0.15, 0); put(t, cyl(0.42, 0.42, 0.62, '#22252e'), 0, 0.6, 0); put(t, cyl(0.2, 0.42, 0.16, '#22252e'), 0, 0.99, 0); put(t, cyl(0.15, 0.15, 0.07, '#22252e'), 0, 1.09, 0); for (const q of [0.42, 0.62, 0.8]) put(t, mesh(new T.TorusGeometry(0.42, 0.018, 8, 36), '#2f333f'), 0, q, 0, Math.PI / 2); } return g; }
export function pole(next = 8) { const g = group(); put(g, cyl(0.06, 0.09, 4.6, C.grey), 0, 2.3, 0); for (const y of [4.1, 4.4]) { put(g, box(0.08, 0.07, 0.9, C.dark, 0.02), 0, y, 0); } if (next) for (const [y, z] of [[4.15, -0.4], [4.15, 0.4], [4.45, 0.4]]) { const c = new T.CatmullRomCurve3(Array.from({ length: 13 }, (_, i) => { const u = i / 12; return new T.Vector3(u * next, y - 0.5 * 4 * u * (1 - u), z); })); g.add(mesh(new T.TubeGeometry(c, 40, 0.014, 6), C.ink)); } return g; }
export function wall(w, h = 1.2, c = C.wall, capc = C.cobalt) { const g = group(); put(g, box(w, h, 0.18, c, 0.03), 0, h / 2, 0); put(g, box(w + 0.06, 0.1, 0.28, capc, 0.03), 0, h + 0.04, 0); return g; }
export function scooter(c = C.red) { const g = group(); for (const x of [-0.5, 0.55]) { put(g, cyl(0.2, 0.2, 0.1, '#20242f'), x, 0.2, 0, Math.PI / 2); put(g, cyl(0.09, 0.09, 0.12, C.grey), x, 0.2, 0, Math.PI / 2); } put(g, box(0.75, 0.34, 0.3, c, 0.13), -0.38, 0.47, 0); put(g, box(0.72, 0.1, 0.27, C.ink, 0.05), -0.36, 0.69, 0); put(g, box(0.5, 0.07, 0.26, c, 0.03), 0.16, 0.28, 0); put(g, box(0.1, 0.62, 0.36, c, 0.05), 0.42, 0.55, 0, 0, 0, 0.18); put(g, box(0.16, 0.18, 0.22, c, 0.06), 0.36, 0.93, 0); rod(g, [0.34, 0.98, -0.3], [0.34, 0.98, 0.3], 0.022, C.ink); put(g, ball(0.06, C.white), 0.45, 0.95, 0); return g; }
export function auto() { const g = group(), G = '#2f7d4f', Y = '#ffd23c'; put(g, box(1.9, 0.5, 1.15, G, 0.12), -0.1, 0.55, 0); put(g, box(0.6, 0.6, 0.95, G, 0.2), 0.8, 0.62, 0, 0, 0, -0.15); put(g, box(1.75, 0.16, 1.2, Y, 0.08), -0.15, 1.66, 0); put(g, box(0.12, 0.9, 1.1, Y, 0.05), -0.98, 1.2, 0); for (const z of [-0.54, 0.54]) { rod(g, [0.72, 0.85, z], [0.52, 1.62, z], 0.035, G); rod(g, [-0.2, 0.75, z], [-0.2, 1.62, z], 0.03, G); } put(g, box(0.03, 0.55, 0.95, mat(C.glass, 0.15), 0.01), 0.64, 1.24, 0, 0, 0, 0.25); put(g, box(0.5, 0.14, 0.95, C.ink, 0.05), -0.65, 0.86, 0); for (const [x, z] of [[0.85, 0], [-0.65, 0.5], [-0.65, -0.5]]) put(g, cyl(0.21, 0.21, 0.12, '#20242f'), x, 0.21, z, Math.PI / 2), put(g, cyl(0.09, 0.09, 0.14, C.grey), x, 0.21, z, Math.PI / 2); put(g, ball(0.09, C.white), 1.1, 0.72, 0); return g; }
export function stall() { const g = group(); put(g, box(1.7, 0.85, 0.8, C.cobalt, 0.04), 0, 0.5, 0); put(g, box(1.8, 0.07, 0.95, C.white, 0.02), 0, 0.95, 0); for (const x of [-0.82, 0.82]) for (const z of [-0.4, 0.45]) rod(g, [x, 0, z], [x, 2.05 - (z > 0 ? 0.2 : 0), z], 0.03, C.trunk); const n = 7; for (let i = 0; i < n; i++) put(g, box(2.1 / n, 0.05, 1.35, i % 2 ? C.white : C.red, 0.012), (i - 3) * 2.1 / n, 2.0, 0.08, 0.2); put(g, cyl(0.13, 0.17, 0.22, C.grey), -0.45, 1.1, 0.1); rod(g, [-0.3, 1.1, 0.1], [-0.14, 1.22, 0.1], 0.025, C.grey); for (let i = 0; i < 4; i++) put(g, cyl(0.04, 0.032, 0.1, '#c98b4f'), 0.1 + i * 0.13, 1.03, 0.2); for (let i = 0; i < 3; i++) { put(g, cyl(0.09, 0.09, 0.22, '#e7b864'), 0.15 + i * 0.22, 1.1, -0.2); put(g, cyl(0.095, 0.095, 0.04, C.red), 0.15 + i * 0.22, 1.23, -0.2); } return g; }
export function stopSign() { const g = group(); put(g, cyl(0.04, 0.04, 2.1, C.dark), 0, 1.05, 0); put(g, box(0.62, 0.62, 0.05, C.cobalt, 0.08), 0, 2.1, 0); put(g, box(0.36, 0.26, 0.03, C.bus, 0.05), 0, 2.13, 0.025); put(g, box(0.3, 0.1, 0.035, C.ink, 0.02), 0, 2.17, 0.026); for (const x of [-0.1, 0.1]) put(g, cyl(0.04, 0.04, 0.04, C.white), x, 1.98, 0.025, Math.PI / 2); return g; }
export function flyover(len = 15) { const g = group(), y = 3.55; put(g, box(len, 0.5, 6.4, C.wall, 0.05), 0, y, 0.1); put(g, box(len, 0.04, 6, '#4a5471', 0.01), 0, y + 0.26, 0.1); for (let i = 0; i < len / 1.6; i++) put(g, box(0.8, 0.02, 0.1, C.white, 0.005), -len / 2 + 0.7 + i * 1.6, y + 0.29, -0.2); for (const z of [-3.0, 3.2]) { put(g, box(len, 0.62, 0.2, C.white, 0.05), 0, y + 0.5, z); for (let i = 0; i < len / 1.0; i++) if (i % 2 === 0) put(g, box(1.0, 0.24, 0.02, z > 0 ? C.ink : C.grey, 0.005), -len / 2 + 0.5 + i, y + 0.52, z + 0.105); } for (const x of [-len * 0.31, len * 0.31]) { put(g, box(1.0, 0.45, 5.8, C.grey, 0.1), x, y - 0.4, 0.1); for (const z of [2.75, -2.55]) { put(g, cyl(0.42, 0.46, 3.1, C.grey, 36), x, 1.55, z); for (let q = 0; q < 2; q++) put(g, cyl(0.465, 0.465, 0.2, q ? C.ink : C.bus, 36), x, 0.35 + q * 0.2, z); } } return g; }
export function gate() { const g = group(); for (const x of [-1.9, 1.9]) { put(g, box(0.55, 3.0, 0.55, C.white, 0.05), x, 1.5, 0); put(g, box(0.7, 0.16, 0.7, C.cobalt, 0.04), x, 3.05, 0); } put(g, box(4.3, 0.85, 0.3, C.cobalt, 0.06), 0, 3.15, 0.06); const a = sign('विद्यालय', 0.54, { color: '#ffffff', deva: true }), b = sign('SCHOOL', 0.4, { color: '#ffffff' }); put(g, a, -0.9, 3.13, 0.22); put(g, b, 0.85, 3.15, 0.22); for (const k of [-1, 1]) { const d = group(); put(g, d, k * 1.6, 0, 0, 0, k * 1.15); for (let i = 0; i < 7; i++) rod(d, [-k * i * 0.22, 0.1, 0], [-k * i * 0.22, 1.9 + Math.sin(i / 6 * 3.1) * 0.15, 0], 0.025, C.ink); for (const y of [0.3, 1.1, 1.8]) rod(d, [0, y, 0], [-k * 1.35, y, 0], 0.03, C.ink); } return g; }
export function schoolhouse() { const g = group(); put(g, box(10, 3.2, 2.4, C.white, 0.06), 0, 1.6, 0); put(g, box(10.2, 0.18, 2.7, C.cobalt, 0.04), 0, 3.25, 0); put(g, box(2.4, 0.95, 2.5, C.bus, 0.05), 0, 3.75, 0); put(g, box(2.6, 0.14, 2.6, C.cobalt, 0.04), 0, 4.26, 0); const c = cyl(0.33, 0.33, 0.06, C.white, 40); put(g, c, 0, 3.78, 1.27, Math.PI / 2); rod(g, [0, 3.78, 1.31], [-0.17, 3.8, 1.31], 0.018, C.ink); rod(g, [0, 3.78, 1.31], [0.02, 3.55, 1.31], 0.015, C.ink); for (let f = 0; f < 2; f++) for (let i = 0; i < 8; i++) { const x = -4.35 + i * 1.243; put(g, box(0.78, 0.8, 0.06, mat(C.glass, 0.3), 0.02), x, 0.85 + f * 1.5, 1.2); for (let q = 0; q < 4; q++) rod(g, [x - 0.27 + q * 0.18, 0.46 + f * 1.5, 1.26], [x - 0.27 + q * 0.18, 1.24 + f * 1.5, 1.26], 0.012, C.white); } return g; }
export function shed() { const g = group(); for (const x of [-4, 0, 4]) for (const z of [-1.4, 1.6]) put(g, cyl(0.08, 0.08, 3.5, C.dark), x, 1.75, z); for (let i = 0; i < 30; i++) put(g, box(0.3, 0.09, 4, i % 2 ? C.sky : '#8ea6d9', 0.03), -4.45 + i * 0.307, 3.55, 0.1, 0.13); put(g, box(9, 2.6, 0.12, C.wall, 0.02), 0, 1.3, -1.5); return g; }
// A flat slab with properly round corners, for a phone.
export function slab(w, h, d, rad, c) { const s = new T.Shape(), x = w / 2, y = h / 2; s.moveTo(-x + rad, -y); s.lineTo(x - rad, -y); s.quadraticCurveTo(x, -y, x, -y + rad); s.lineTo(x, y - rad); s.quadraticCurveTo(x, y, x - rad, y); s.lineTo(-x + rad, y); s.quadraticCurveTo(-x, y, -x, y - rad); s.lineTo(-x, -y + rad); s.quadraticCurveTo(-x, -y, -x + rad, -y); const b = Math.min(0.02, d / 4); const g = new T.ExtrudeGeometry(s, { depth: d - 2 * b, bevelEnabled: true, bevelSize: b, bevelThickness: b, bevelSegments: 3, curveSegments: 14 }); g.translate(0, 0, -d / 2 + b); return mesh(g, c); }
export { T, mesh, rod };
