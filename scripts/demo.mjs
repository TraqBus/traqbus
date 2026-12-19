// All of Traqbus with made-up data, on this computer: the API, two moving buses and the three web apps.
//   TRAQBUS_TEST_DATABASE_URL=postgres://... npm run demo      (or put the URL in .env.test.local)
// Office http://localhost:5183, crew http://localhost:5184, parent http://localhost:5185.
// Works in a schema of its own, which Ctrl+C removes. Sign-in is the fixture kind: never put this online.
import { spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { readdir, readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import pg from 'pg';
import { evaluateTrips } from '../apps/api/src/eta/evaluator.ts';
import { buildServer } from '../apps/api/src/main.ts';

const root = fileURLToPath(new URL('../', import.meta.url));
const url = process.env.TRAQBUS_TEST_DATABASE_URL;
if (!url) throw new Error('Set TRAQBUS_TEST_DATABASE_URL to a test database');
const tag = randomUUID().replaceAll('-', '').slice(0, 10), schema = 'demo_' + tag, role = 'demo_rt_' + tag;
const admin = new pg.Client({ connectionString: url });
await admin.connect();
await admin.query(`CREATE SCHEMA ${schema}; SET search_path TO ${schema}; CREATE ROLE ${role} NOLOGIN; GRANT ${role} TO CURRENT_USER WITH SET TRUE`);
const dir = root + 'apps/api/migrations/';
for (const f of (await readdir(dir)).filter(n => n.endsWith('.sql')).sort()) await admin.query(await readFile(dir + f, 'utf8'));
await admin.query('CREATE TABLE IF NOT EXISTS schema_migrations (filename text PRIMARY KEY, applied_at timestamptz NOT NULL DEFAULT now())');
await admin.query((await readFile(root + 'apps/api/runtime-grants.sql', 'utf8')).replaceAll('traqbus_runtime', role).replaceAll('SCHEMA public', 'SCHEMA ' + schema));
const t1 = randomUUID(), t2 = randomUUID(), t3 = randomUUID(), y = randomUUID(), S = "'school-a'";
const today = new Date(Date.now() + 5.5 * 3600e3).toISOString().slice(0, 10), past = new Date(Date.now() + 5.5 * 3600e3 - 864e5).toISOString().slice(0, 10);
const next = days => new Date(Date.now() + 5.5 * 3600e3 + days * 864e5).toISOString().slice(0, 10);
const names = ['Asha Verma', 'Kabir Khan', 'Meera Nair', 'Rohan Das', 'Zoya Ali', 'Ishaan Rao', 'Tara Singh', 'Dev Patel'];
await admin.query(`INSERT INTO schools (id, name, phone, emergency_phone, plan) VALUES (${S}, 'Sunrise Public School', '01244001234', '9876543210', 'pro'), ('school-b', 'Sunrise Public School, West', NULL, NULL, 'pro');
 INSERT INTO school_members (school_id, user_id, role, display_name) VALUES ('school-b','dispatcher-a','dispatcher','Office'),(${S},'dispatcher-a','dispatcher','Office'),(${S},'crew-a','crew','Ramesh Kumar'),(${S},'crew-b','crew','Sunita Devi'),(${S},'guardian-a1','guardian','Parent');
 INSERT INTO students (school_id,id,roster_number,name,class) VALUES ${names.map((n, i) => `(${S},'st${i}','${i + 1}','${n}','${5 + i % 4}-A')`).join(',')};
 INSERT INTO guardian_links (school_id,student_id,guardian_id) VALUES (${S},'st0','guardian-a1'),(${S},'st1','guardian-a1');
 INSERT INTO routes (school_id,id,name) VALUES (${S},'r1','Sector 14 morning'),(${S},'r2','Old Town morning');
 INSERT INTO route_stops (school_id,route_id,id,position,name,latitude,longitude,planned_time) VALUES
  (${S},'r1','a',0,'Market Gate',28.4700,77.0300,'07:10'),(${S},'r1','b',1,'Water Tank',28.4760,77.0420,'07:18'),(${S},'r1','c',2,'Park Road',28.4830,77.0500,'07:26'),(${S},'r1','d',3,'School',28.4920,77.0620,'07:40'),
  (${S},'r2','a',0,'Clock Tower',28.4600,77.0500,'07:15'),(${S},'r2','d',1,'School',28.4920,77.0620,'07:45');
 INSERT INTO vehicles (school_id,id,registration,capacity,route_id) VALUES (${S},'v1','HR26AB1234',40,'r1'),(${S},'v2','HR26CD5678',32,'r2');
 INSERT INTO student_stops (school_id,route_id,student_id,stop_id) VALUES ${names.map((_, i) => `(${S},'${i < 5 ? 'r1' : 'r2'}','st${i}','${i < 5 ? 'abc'[i % 3] : 'a'}')`).join(',')};
 INSERT INTO staff (school_id,id,kind,name,phone,vehicle_id,user_id) VALUES (${S},'d1','driver','Ramesh Kumar','+919876500001','v1','crew-a'),(${S},'d2','driver','Sunita Devi','+919876500002','v2','crew-b')`);
for (const [id, date, crew, bus, route, status, start, kids] of [[t1, today, 'crew-a', 'v1', 'r1', 'active', '07:05', [0, 1, 2, 3, 4]], [t2, today, 'crew-b', 'v2', 'r2', 'active', '07:10', [5, 6, 7]], [t3, today, 'crew-a', 'v1', 'r1', 'scheduled', '23:50', [0, 1]], [y, past, 'crew-a', 'v1', 'r1', 'completed', '07:05', [0, 1, 2, 3, 4]]]) {
  const started = status === 'scheduled' ? 'NULL' : `('${date} ${start}'::timestamp AT TIME ZONE 'Asia/Kolkata') + interval '9 min'`;
  await admin.query(`INSERT INTO trips (school_id,id,service_date,crew_id,vehicle_id,route_id,status,planned_start,started_at,ended_at,location_source,capture_session${status === 'completed' ? ',final_sequence' : ''}) VALUES (${S},'${id}','${date}','${crew}','${bus}','${route}','${status}','${start}',${started},${status === 'completed' ? started + " + interval '38 min'" : 'NULL'},'phone',${status === 'scheduled' ? 'NULL' : 'gen_random_uuid()'}${status === 'completed' ? ',0' : ''})`);
  await admin.query(`INSERT INTO trip_students (school_id,trip_id,student_id) VALUES ${kids.map(k => `(${S},'${id}','st${k}')`).join(',')}`);
}
await admin.query(`INSERT INTO attendance_events (school_id,trip_id,student_id,kind,recorded_at,recorded_by,client_event_id) VALUES ${[0, 1, 2].map(k => `(${S},'${y}','st${k}','boarded',${Date.now() - 864e5},'crew-a',gen_random_uuid())`).join(',')},(${S},'${y}','st3','absent',${Date.now() - 864e5},'crew-a',gen_random_uuid())`);
await admin.query(`INSERT INTO vehicle_issues (school_id,id,trip_id,vehicle_id,reported_by,category,note) VALUES (${S},gen_random_uuid(),'${t2}','v2','crew-b','tyre','Front left is losing air');
 INSERT INTO complaints (school_id,id,guardian_id,student_id,category,body) VALUES (${S},gen_random_uuid(),'guardian-a1','st0','late','The bus came 15 minutes late twice this week.');
 INSERT INTO crew_checkins (school_id,user_id,service_date,faults) VALUES (${S},'crew-b','${today}','{lights}');
 INSERT INTO school_members (school_id, user_id, role, display_name, office_role) VALUES (${S},'viewer-a','dispatcher','Principal','viewer');
 INSERT INTO holidays (school_id, day, name) VALUES (${S}, '${next(5)}', 'Founders day');
 INSERT INTO route_changes (school_id,id,route_id,stop_id,use_stop_id,from_date,to_date,note,created_by) VALUES (${S},gen_random_uuid(),'r1','b','c','${today}','${next(2)}','Road work at Water Tank. Please use Park Road for three days.','dispatcher-a');
 INSERT INTO student_absences (school_id,student_id,day,told_by) VALUES (${S},'st1','${today}','guardian-a1');
 INSERT INTO vehicle_services (school_id,id,vehicle_id,due_on,note) VALUES (${S},gen_random_uuid(),'v1','${past}','Brake pads'),(${S},gen_random_uuid(),'v1','${next(20)}','Oil change')`);
const { server, pool } = buildServer({ ...process.env, AUTH_MODE: 'fixture', NODE_ENV: 'development', DATABASE_URL: url });
pool.on('connect', c => c.query(`SET search_path TO ${schema}; SET ROLE ${role}`));
const PORT = process.env.PORT ?? '8090';
server.listen(Number(PORT), '127.0.0.1');
const apps = [['admin', 5183], ['crew', 5184], ['parent', 5185]].map(([app, port]) => spawn(process.execPath, [root + 'apps/' + app + '/node_modules/vite/bin/vite.js', '--port', String(port), '--strictPort'],
  { cwd: root + 'apps/' + app, env: { ...process.env, VITE_DEV_API_TARGET: 'http://127.0.0.1:' + PORT }, stdio: 'ignore' }));
console.log('Office http://localhost:5183\nCrew   http://localhost:5184\nParent http://localhost:5185\nCtrl+C stops everything and removes the data.');
let n = 0;
const step = async () => {
  n++;
  const k = (n % 120) / 120;
  for (const [trip, lat, lng] of [[t1, 28.47 + 0.022 * k, 77.03 + 0.032 * k], [t2, 28.455, 77.085]])
    await admin.query(`INSERT INTO location_fixes (school_id,trip_id,sequence,latitude,longitude,captured_at) VALUES (${S},$1,$2,$3,$4,$5)`, [trip, n, trip === t2 && n < 3 ? 28.46 : lat, trip === t2 && n < 3 ? 77.05 : lng, Date.now()]);
  await evaluateTrips(pool, e => console.error('eval', e.message));
};
const timer = setInterval(() => step().catch(e => console.error('step', e.message)), 9000);
let stopping = false;
async function stop() {
  if (stopping) return;
  stopping = true;
  clearInterval(timer);
  apps.forEach(a => a.kill());
  server.close();
  server.closeAllConnections();
  await pool.end();
  await admin.query(`DROP SCHEMA ${schema} CASCADE; DROP ROLE ${role}`);
  await admin.end();
  process.exit(0);
}
process.on('SIGTERM', stop);
process.on('SIGINT', stop);
