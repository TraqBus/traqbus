// Seed a synthetic fleet for the k6 load test (tests/load/pilot.js). Writes rows straight into
// the database as the table owner, the way scripts/provision-device.mjs and
// scripts/seed-staging.mjs do, then writes the device secrets and guardian targets to a JSON
// file that k6 reads. Only the SHA-256 of each secret is stored in the database.
//
//   LOAD_DATABASE_URL=postgres://... SCHOOLS=100 BUSES_PER_SCHOOL=20 GUARDIANS_PER_BUS=10 \
//     node tests/load/seed-load.mjs
//
// Every school, vehicle, device, member, student and trip gets a per-run prefix, so a run never
// collides with existing rows. Use a disposable database: there is no cleanup step, because
// several tables keep their records on purpose (audit and retention triggers).
//
// Shape per bus: one vehicle, one vendor_feed device with a secret, one crew member, one active
// trip with locationSource device, and GUARDIANS_PER_BUS students each with their own guardian.
// Many devices and guardians spread the load, so the per-device and per-guardian request
// budgets (apps/api/src/ingest-limits.ts, 1 per second each) are never the thing measured.
import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import pg from 'pg';

const env = process.env;
const url = env.LOAD_DATABASE_URL;
if (!url) throw new Error('Set LOAD_DATABASE_URL to a disposable database that has the migrations applied');
const count = (name, fallback) => {
  const value = Number(env[name] ?? fallback);
  if (!Number.isSafeInteger(value) || value < 1) throw new Error(name + ' must be a positive integer');
  return value;
};
const SCHOOLS = count('SCHOOLS', 10);
const BUSES = count('BUSES_PER_SCHOOL', 20);
const GUARDIANS = count('GUARDIANS_PER_BUS', 10);
const out = env.OUT ?? fileURLToPath(new URL('./fixture.local.json', import.meta.url));
const run = env.RUN ?? 'load' + randomBytes(3).toString('hex');
if (!/^[A-Za-z0-9-]{1,30}$/.test(run)) throw new Error('RUN must be letters, digits or dashes');

const today = new Date().toISOString().slice(0, 10);
const sha256 = value => createHash('sha256').update(value).digest('hex');
const devices = [];
const guardians = [];

const client = new pg.Client({ connectionString: url });
await client.connect();
try {
  for (let s = 0; s < SCHOOLS; s++) {
    const school = `${run}-s${s}`;
    const rows = { members: [], vehicles: [], devices: [], students: [], links: [], trips: [], roster: [] };
    rows.members.push([`${school}-disp`, 'dispatcher']);
    for (let b = 0; b < BUSES; b++) {
      const bus = `${school}-b${b}`;
      const secret = randomBytes(32).toString('base64url');
      const tripId = randomUUID();
      rows.vehicles.push(bus);
      rows.devices.push([`${bus}-dev`, bus, sha256(secret)]);
      rows.members.push([`${bus}-crew`, 'crew']);
      rows.trips.push([tripId, `${bus}-crew`, bus, randomUUID()]);
      devices.push({ id: `${bus}-dev`, secret });
      for (let g = 0; g < GUARDIANS; g++) {
        const student = `${bus}-st${g}`, guardian = `${bus}-g${g}`;
        rows.students.push(student);
        rows.members.push([guardian, 'guardian']);
        rows.links.push([student, guardian]);
        rows.roster.push([tripId, student]);
        guardians.push({ userId: guardian, schoolId: school, tripId, studentId: student });
      }
    }
    // One transaction per school keeps each statement small and a failure leaves no half school.
    await client.query('BEGIN');
    await client.query('INSERT INTO schools (id) VALUES ($1)', [school]);
    await client.query(
      'INSERT INTO school_members (school_id, user_id, role) SELECT $1, u, r FROM unnest($2::text[], $3::text[]) AS m(u, r)',
      [school, rows.members.map(m => m[0]), rows.members.map(m => m[1])]);
    await client.query(
      'INSERT INTO vehicles (school_id, id, registration) SELECT $1, v, v FROM unnest($2::text[]) AS v',
      [school, rows.vehicles]);
    await client.query(
      `INSERT INTO tracking_devices (id, school_id, vehicle_id, kind, secret_sha256, activated_at)
       SELECT d, $1, v, 'vendor_feed', h, now() FROM unnest($2::text[], $3::text[], $4::text[]) AS x(d, v, h)`,
      [school, rows.devices.map(d => d[0]), rows.devices.map(d => d[1]), rows.devices.map(d => d[2])]);
    await client.query(
      'INSERT INTO students (school_id, id, roster_number) SELECT $1, st, st FROM unnest($2::text[]) AS st',
      [school, rows.students]);
    await client.query(
      'INSERT INTO guardian_links (school_id, student_id, guardian_id) SELECT $1, st, g FROM unnest($2::text[], $3::text[]) AS l(st, g)',
      [school, rows.links.map(l => l[0]), rows.links.map(l => l[1])]);
    // One route per bus with 10 stops about 1 km apart and a child at each, so the background evaluator
    // does its full work: arrival times, bus-near alerts and route alerts.
    await client.query('INSERT INTO routes (school_id, id, name) SELECT $1, v, v FROM unnest($2::text[]) AS v', [school, rows.vehicles]);
    await client.query(`INSERT INTO route_stops (school_id, route_id, id, position, name, latitude, longitude)
      SELECT $1, v, v || '-p' || n, n, 'Stop ' || n, 12.9 + n * 0.009, 77.5 FROM unnest($2::text[]) AS v, generate_series(0, 9) n`, [school, rows.vehicles]);
    await client.query(`INSERT INTO student_stops (school_id, route_id, student_id, stop_id)
      SELECT $1, left(st, strpos(st, '-st') - 1), st, left(st, strpos(st, '-st') - 1) || '-p' || (split_part(st, '-st', 2)::int % 10) FROM unnest($2::text[]) AS st`, [school, rows.students]);
    // Active device trips, as if the crew had pressed start. The capture session is required by
    // the active status check; device trips never use it.
    await client.query(
      `INSERT INTO trips (school_id, id, crew_id, service_date, location_source, vehicle_id, route_id, status, capture_session, started_at)
       SELECT $1, t, c, $2::date, 'device', v, v, 'active', cs, now()
       FROM unnest($3::uuid[], $4::text[], $5::text[], $6::uuid[]) AS x(t, c, v, cs)`,
      [school, today, rows.trips.map(t => t[0]), rows.trips.map(t => t[1]), rows.trips.map(t => t[2]), rows.trips.map(t => t[3])]);
    await client.query(
      'INSERT INTO trip_students (school_id, trip_id, student_id) SELECT $1, t, st FROM unnest($2::uuid[], $3::text[]) AS r(t, st)',
      [school, rows.roster.map(r => r[0]), rows.roster.map(r => r[1])]);
    await client.query('COMMIT');
  }
} catch (error) {
  await client.query('ROLLBACK').catch(() => {});
  throw error;
} finally {
  await client.end();
}

// The file holds live device secrets for this database: keep it out of git (see .gitignore).
await writeFile(out, JSON.stringify({ run, devices, guardians }), { mode: 0o600 });
console.log(`Seeded run ${run}: ${SCHOOLS} schools, ${devices.length} devices and active trips, ${guardians.length} guardians. Wrote ${out}`);
