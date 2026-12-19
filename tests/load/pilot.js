// k6 load test at pilot scale (issue #103, TEST_PLAN.md "Load targets").
// Two open-model scenarios run together: hardware devices pushing positions and guardians
// polling their child's trip snapshot. Each request picks the next device or guardian in turn,
// so a request rate R spread over N devices is R / N per device. Keep that well under the
// 1 per second budget in apps/api/src/ingest-limits.ts, or the test measures the limiter.
//
//   k6 run -e BASE_URL=http://127.0.0.1:8080 -e FIXTURE=./fixture.local.json tests/load/pilot.js
//
// Env:
//   BASE_URL      API origin (required)
//   FIXTURE       JSON written by seed-load.mjs, path relative to this file (default ./fixture.local.json)
//   AUTH          fixture (x-test-* headers, AUTH_MODE=fixture servers only) or bearer
//                 (each guardian entry needs a token field; see README)
//   INGEST_RATE   device posts per second (default 200)
//   READ_RATE     guardian snapshot reads per second (default 1300)
//   DURATION      steady-state length (default 5m)
//   MAX_VUS       ceiling per scenario (default 2000)
import http from 'k6/http';
import { check } from 'k6';
import exec from 'k6/execution';
import { SharedArray } from 'k6/data';

const BASE_URL = __ENV.BASE_URL;
if (!BASE_URL) throw new Error('Set BASE_URL');
const AUTH = __ENV.AUTH || 'fixture';
if (!['fixture', 'bearer'].includes(AUTH)) throw new Error('AUTH must be fixture or bearer');
const FIXTURE = __ENV.FIXTURE || './fixture.local.json';
const INGEST_RATE = Number(__ENV.INGEST_RATE || 200);
const READ_RATE = Number(__ENV.READ_RATE || 1300);
const DURATION = __ENV.DURATION || '5m';
const MAX_VUS = Number(__ENV.MAX_VUS || 2000);

const devices = new SharedArray('devices', () => JSON.parse(open(FIXTURE)).devices);
const guardians = new SharedArray('guardians', () => JSON.parse(open(FIXTURE)).guardians);

// Each subject's budget is 1 request per second; stay at half of it at most.
for (const [name, rate, n] of [['devices', INGEST_RATE, devices.length], ['guardians', READ_RATE, guardians.length]]) {
  if (rate / n > 0.5) throw new Error(`${rate}/s over ${n} ${name} is ${(rate / n).toFixed(2)}/s each; seed more ${name} so the rate limiter is not what gets measured`);
}
if (AUTH === 'bearer' && !guardians.every(g => g.token)) throw new Error('AUTH=bearer needs a token on every guardian in the fixture');

const scenario = (exec_, rate) => ({
  executor: 'constant-arrival-rate',
  exec: exec_,
  rate,
  timeUnit: '1s',
  duration: DURATION,
  preAllocatedVUs: Math.min(MAX_VUS, Math.max(10, Math.ceil(rate / 5))),
  maxVUs: MAX_VUS,
});

export const options = {
  discardResponseBodies: true,
  scenarios: {
    ingest: scenario('ingest', INGEST_RATE),
    snapshot: scenario('snapshot', READ_RATE),
  },
  // Pass criteria from TEST_PLAN.md. 429s count as failures, so a limiter hit fails the run.
  // dropped_iterations means k6 could not hold the arrival rate (too few VUs or a slow server).
  thresholds: {
    'http_req_duration{scenario:ingest}': ['p(95)<300'],
    'http_req_duration{scenario:snapshot}': ['p(95)<300'],
    'http_req_failed{scenario:ingest}': ['rate==0'],
    'http_req_failed{scenario:snapshot}': ['rate==0'],
    checks: ['rate==1'],
    dropped_iterations: ['count==0'],
  },
  summaryTrendStats: ['avg', 'med', 'p(95)', 'p(99)', 'max'],
};

export function ingest() {
  const n = exec.scenario.iterationInTest % devices.length, device = devices[n];
  // Each bus drives its seeded route at about 8 m/s, starting at its own place on it.
  const done = ((Date.now() / 1000 + n * 7) % 1100) / 1100;
  const body = JSON.stringify({ positions: [{
    capturedAt: Date.now(), latitude: 12.9 + done * 0.081, longitude: 77.5 + Math.random() / 10000,
  }] });
  const res = http.post(`${BASE_URL}/v1/devices/${device.id}/positions`, body, {
    headers: { authorization: 'Bearer ' + device.secret, 'content-type': 'application/json' },
    tags: { name: 'POST /v1/devices/{deviceId}/positions' },
  });
  check(res, { 'ingest 200': r => r.status === 200 });
}

export function snapshot() {
  const g = guardians[exec.scenario.iterationInTest % guardians.length];
  const headers = AUTH === 'fixture'
    ? { 'x-test-user': g.userId, 'x-test-school': g.schoolId, 'x-test-role': 'guardian', 'traqbus-role': 'guardian' }
    : { authorization: 'Bearer ' + g.token, 'traqbus-school': g.schoolId, 'traqbus-role': 'guardian' };
  const res = http.get(`${BASE_URL}/v1/trips/${g.tripId}/students/${g.studentId}`, {
    headers, tags: { name: 'GET /v1/trips/{tripId}/students/{studentId}' },
  });
  check(res, { 'snapshot 200': r => r.status === 200 });
}
