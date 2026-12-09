// Pilot-scale load: N buses pushing device positions + parents polling snapshots.
// Seeds its own school/vehicles/devices/trip directly in the DB, then drives the API.
//   DATABASE_URL=... API=http://127.0.0.1:8080 BUSES=200 READERS=200 SECONDS=30 node tests/load/pilot-load.mjs
// Defaults are a laptop smoke. Pilot target (TEST_PLAN.md): ~200 writes/s and ~1300 reads/s,
// p95 < 300 ms, zero errors. Fixture auth only (AUTH_MODE=fixture); never point at production.
import { createHash, randomBytes, randomUUID } from 'node:crypto';
import pg from 'pg';

const env = process.env;
const API = env.API ?? 'http://127.0.0.1:8080';
const BUSES = Number(env.BUSES ?? 50), READERS = Number(env.READERS ?? 50), SECONDS = Number(env.SECONDS ?? 15);
const WRITE_EVERY_MS = 1000, READ_EVERY_MS = 1000; // aggressive vs real 10 s / 15 s, so N buses ~= N writes/s
if (!env.DATABASE_URL) throw new Error('Set DATABASE_URL');

const run = randomBytes(4).toString('hex'), school = 'load-' + run, tripId = randomUUID();
const db = new pg.Client({ connectionString: env.DATABASE_URL });
await db.connect();
const devices = [];
await db.query('BEGIN');
await db.query('INSERT INTO schools VALUES ($1)', [school]);
await db.query("INSERT INTO school_members (school_id, user_id, role) VALUES ($1,'disp','dispatcher'),($1,'crew','crew'),($1,'g','guardian')", [school]);
await db.query("INSERT INTO students (school_id, id, roster_number) VALUES ($1,'stu','1')", [school]);
await db.query("INSERT INTO guardian_links (school_id, student_id, guardian_id) VALUES ($1,'stu','g')", [school]);
for (let i = 0; i < BUSES; i++) {
  const secret = randomBytes(24).toString('base64url'), id = `${run}-dev${i}`;
  await db.query('INSERT INTO vehicles (school_id, id, registration) VALUES ($1,$2,$2)', [school, 'v' + i]);
  await db.query("INSERT INTO tracking_devices (id, school_id, vehicle_id, kind, secret_sha256, activated_at) VALUES ($1,$2,$3,'ais140',$4, now())",
    [id, school, 'v' + i, createHash('sha256').update(secret).digest('hex')]);
  devices.push({ id, secret });
}
await db.query('COMMIT');

const h = (user, role) => ({ 'x-test-user': user, 'x-test-school': school, 'x-test-role': role, 'content-type': 'application/json' });
const day = new Date().toISOString().slice(0, 10);
let r = await fetch(API + '/v1/trips', { method: 'POST', headers: h('disp', 'dispatcher'),
  body: JSON.stringify({ tripId, crewId: 'crew', studentIds: ['stu'], serviceDate: day, locationSource: 'device', vehicleId: 'v0' }) });
if (r.status !== 201) throw new Error('publish ' + r.status);
r = await fetch(API + `/v1/trips/${tripId}/start`, { method: 'POST', headers: h('crew', 'crew') });
if (r.status !== 200) throw new Error('start ' + r.status);

const stats = { write: [], read: [], errors: 0, statuses: {} };
const deadline = Date.now() + SECONDS * 1000;
async function timed(kind, request) {
  const t0 = performance.now();
  try {
    const res = await request();
    await res.arrayBuffer();
    if (!res.ok) { stats.errors++; stats.statuses[res.status] = (stats.statuses[res.status] ?? 0) + 1; }
  } catch { stats.errors++; }
  stats[kind].push(performance.now() - t0);
}
async function loop(every, fn) {
  await new Promise(res => setTimeout(res, Math.random() * every));
  while (Date.now() < deadline) {
    const next = Date.now() + every;
    await fn();
    await new Promise(res => setTimeout(res, Math.max(0, next - Date.now())));
  }
}
const writers = devices.map(d => loop(WRITE_EVERY_MS, () => timed('write', () => fetch(`${API}/v1/devices/${d.id}/positions`, {
  method: 'POST', headers: { authorization: 'Bearer ' + d.secret, 'content-type': 'application/json' },
  body: JSON.stringify({ positions: [{ capturedAt: Date.now(), latitude: 26.9 + Math.random() / 100, longitude: 75.8 }] }),
}))));
const readers = Array.from({ length: READERS }, () => loop(READ_EVERY_MS, () => timed('read',
  () => fetch(`${API}/v1/trips/${tripId}/students/stu`, { headers: h('g', 'guardian') }))));
await Promise.all([...writers, ...readers]);

const pct = (xs, p) => { const s = [...xs].sort((a, b) => a - b); return s.length ? s[Math.min(s.length - 1, Math.floor(p * s.length))].toFixed(1) : '-'; };
for (const kind of ['write', 'read']) {
  const xs = stats[kind];
  console.log(`${kind}: n=${xs.length} rate=${(xs.length / SECONDS).toFixed(0)}/s p50=${pct(xs, 0.5)}ms p95=${pct(xs, 0.95)}ms p99=${pct(xs, 0.99)}ms`);
}
console.log(`errors=${stats.errors}`, JSON.stringify(stats.statuses));
await db.end();
process.exitCode = stats.errors > 0 || Number(pct(stats.write, 0.95)) > 300 || Number(pct(stats.read, 0.95)) > 300 ? 1 : 0;
