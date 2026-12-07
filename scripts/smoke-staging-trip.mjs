import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { isDeepStrictEqual } from 'node:util';
import { loadTwoSchoolFixture, mapFixtureSubjects } from './seed-staging.mjs';

const { env } = process;
const schoolA = 'school-a';
const schoolB = 'school-b';

function required(name) {
  const value = env[name]?.trim();
  assert(value, 'Set ' + name);
  return value;
}

async function main() {
  const stagingOrigin = required('TRAQBUS_STAGING_ORIGIN');
  assert(URL.canParse(stagingOrigin), 'Set a valid staging origin');
  const origin = new URL(stagingOrigin);
  assert.equal(origin.protocol, 'https:', 'Use the HTTPS staging origin');
  assert(!origin.username && !origin.password && !origin.search && !origin.hash && origin.pathname === '/',
    'Supply only the staging origin');
  const fixture = await loadTwoSchoolFixture();
  const subjectMapping = required('TRAQBUS_STAGING_CLERK_SUBJECTS');
  let mapping;
  try {
    mapping = JSON.parse(subjectMapping);
  } catch {
    throw new Error('TRAQBUS_STAGING_CLERK_SUBJECTS must be valid JSON');
  }
  const seeded = mapFixtureSubjects(fixture, mapping);
  assert(Object.hasOwn(mapping, 'crew-a'), 'Map the crew-a alias to its staging Clerk account');
  const crewIndex = fixture.staff.findIndex(member => member.userId === 'crew-a');
  const crewId = seeded.staff[crewIndex].userId;
  const dispatcher = required('TRAQBUS_STAGING_DISPATCHER_TOKEN');
  const crew = required('TRAQBUS_STAGING_CREW_TOKEN');
  const guardianA = required('TRAQBUS_STAGING_GUARDIAN_A_TOKEN');
  const guardianB = required('TRAQBUS_STAGING_GUARDIAN_B_TOKEN');

  async function request(method, path, actor, schoolId, token, expectedStatus, body) {
    const response = await fetch(new URL('/v1/trips' + path, origin), {
      method,
      redirect: 'error',
      signal: AbortSignal.timeout(15_000),
      headers: {
        authorization: 'Bearer ' + token,
        'traqbus-school': schoolId,
        'traqbus-role': actor,
        ...(body === undefined ? {} : { 'content-type': 'application/json' }),
      },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    assert.equal(response.status, expectedStatus, method + ' ' + path);
    try {
      return await response.json();
    } catch {
      throw new Error(method + ' ' + path + ' returned invalid JSON');
    }
  }

  const tripId = randomUUID();
  const trip = '/' + tripId;
  const plan = { tripId, crewId, studentIds: ['student-a'], serviceDate: new Date().toISOString().slice(0, 10) };
  const publish = status => request('POST', '', 'dispatcher', schoolA, dispatcher, status, plan);
  const crewPost = (action, status, body) => request('POST', trip + '/' + action, 'crew', schoolA, crew, status, body);
  const guardianRead = () => request('GET', trip + '/students/student-a', 'guardian', schoolA, guardianA, 200);

  assert(isDeepStrictEqual(await publish(201), { tripId, status: 'scheduled' }), 'Unexpected publication result');
  assert(isDeepStrictEqual(await publish(200), { tripId, status: 'scheduled' }), 'Unexpected publication retry result');
  assert(isDeepStrictEqual(await guardianRead(), { status: 'scheduled', freshness: 'unavailable', latest: null }),
    'Unexpected scheduled guardian snapshot');
  await request('GET', trip + '/students/student-a', 'guardian', schoolB, guardianB, 404);

  const started = await crewPost('start', 200);
  assert(started?.status === 'active', 'Unexpected trip start status');
  assert(typeof started.captureSession === 'string', 'Missing capture session');
  assert(isDeepStrictEqual(await crewPost('start', 200), started), 'Start retry changed the capture session');
  const captureSession = started.captureSession;

  // Discovery and the guardian child list: the exact reads the Admin, Crew, and Parent
  // panels issue to FIND the trip before invoking the lifecycle routes. Prove them on the
  // real Bearer path, not just the trip lifecycle.
  const childrenResponse = await fetch(new URL('/v1/students', origin), {
    redirect: 'error', signal: AbortSignal.timeout(15_000),
    headers: { authorization: 'Bearer ' + guardianA, 'traqbus-school': schoolA, 'traqbus-role': 'guardian' },
  });
  assert.equal(childrenResponse.status, 200, 'GET /v1/students');
  assert(isDeepStrictEqual(await childrenResponse.json(), { students: [{ studentId: 'student-a', rosterNumber: '042' }] }),
    'Unexpected guardian child list');

  const discover = (actor, schoolId, token) => request('GET', '?serviceDate=' + plan.serviceDate, actor, schoolId, token, 200);
  const guardianTrips = await discover('guardian', schoolA, guardianA);
  assert(guardianTrips.trips.some(t => t.tripId === tripId && t.studentIds.includes('student-a')),
    'Guardian discovery did not surface the active trip with the linked student');
  const crewTrips = await discover('crew', schoolA, crew);
  assert(crewTrips.trips.some(t => t.tripId === tripId), 'Crew discovery did not surface its assigned trip');
  const dispatcherTrips = await discover('dispatcher', schoolA, dispatcher);
  assert(dispatcherTrips.trips.some(t => t.tripId === tripId), 'Dispatcher discovery did not surface the trip');
  // Cross-tenant isolation: discovery has its own role-scope SQL, independent of the
  // snapshot route's. A school-b guardian must never see a school-a trip in discovery.
  const crossTenant = await discover('guardian', schoolB, guardianB);
  assert(!crossTenant.trips.some(t => t.tripId === tripId),
    'Cross-tenant guardian (school-b) saw a school-a trip in discovery');
  const fix = { captureSession, latitude: 28.61, longitude: 77.21, capturedAt: Date.now() };
  assert((await crewPost('fixes', 200, { ...fix, sequence: 2 }))?.outcome === 'recorded', 'Second fix was not recorded');
  assert((await crewPost('fixes', 200, { ...fix, sequence: 2 }))?.outcome === 'duplicate', 'Identical fix was not deduplicated');
  await crewPost('end', 409, { captureSession, finalSequence: 2 });
  assert((await crewPost('fixes', 200, { ...fix, sequence: 1 }))?.outcome === 'recorded', 'Replayed first fix was not recorded');

  const current = await guardianRead();
  assert(current?.status === 'active' && current.freshness === 'fresh' && current.latest?.sequence === 2,
    'Unexpected active guardian snapshot after replay');
  const end = { captureSession, finalSequence: 2 };
  assert((await crewPost('end', 200, end))?.status === 'completed', 'Trip completion was not acknowledged');
  assert((await crewPost('end', 200, end))?.status === 'completed', 'Trip completion was not acknowledged');
  assert(isDeepStrictEqual(await guardianRead(), { status: 'completed', freshness: 'completed', latest: null }),
    'Unexpected completed guardian snapshot');
  console.log('Staging trip smoke passed for trip ' + tripId);
}

main().catch(error => {
  console.error(error.message);
  process.exitCode = 1;
});
