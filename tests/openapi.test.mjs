import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { parse } from 'yaml';

const text = readFileSync(new URL('../apps/api/openapi.yaml', import.meta.url), 'utf8');

test('openapi.yaml parses, every $ref resolves, and every routed path is documented', () => {
  const doc = parse(text);
  assert.equal(doc.openapi, '3.1.1');
  const refs = [...text.matchAll(/\$ref: '#\/([^']+)'/g)].map(m => m[1]);
  const unresolved = refs.filter(ref => ref.split('/').reduce((node, key) => node?.[key], doc) === undefined);
  assert.deepEqual([...new Set(unresolved)], []);
  for (const path of ['/v1/trips', '/v1/students', '/v1/me', '/v1/push-tokens', '/v1/devices/{deviceId}/positions',
    '/v1/routes', '/v1/routes/{routeId}', '/v1/routes/{routeId}/assignments', '/v1/routes/{routeId}/assignments/{studentId}', '/v1/alert-preferences',
    '/v1/vehicles', '/v1/vehicles/{vehicleId}', '/v1/vehicles/{vehicleId}/devices', '/v1/vehicles/{vehicleId}/devices/{deviceId}/revoke', '/v1/trips/{tripId}/attendance', '/v1/roster/import',
    '/v1/trips/repeat', '/v1/trips/{tripId}/cancel', '/v1/trips/{tripId}/delay', '/v1/trips/{tripId}/reassign', '/v1/trips/{tripId}/office-end',
    '/v1/compliance', '/v1/compliance/settings', '/v1/compliance/vehicles/{vehicleId}', '/v1/compliance/report', '/v1/compliance/vehicles/{vehicleId}/vahan', '/v1/compliance/audit', '/v1/compliance/audit/export', '/v1/school', '/v1/staff', '/v1/staff/{id}', '/v1/students/{id}', '/v1/files', '/v1/files/{id}', '/v1/announcements', '/v1/complaints', '/v1/complaints/{id}',
    '/v1/duty', '/v1/route-changes', '/v1/route-changes/{id}/cancel', '/v1/holidays', '/v1/holidays/{id}', '/v1/absences', '/v1/history', '/v1/services', '/v1/services/{id}', '/v1/office', '/v1/campuses', '/v1/announcements/{id}', '/v1/issues', '/v1/issues/{id}/resolve', '/v1/live', '/v1/transport', '/v1/reports/{id}', '/v1/members', '/v1/members/{userId}/{role}/remove', '/v1/members/{userId}/{role}/restore']) {
    assert.ok(doc.paths[path], 'documented: ' + path);
  }
  // Sections appear once (a bad text edit once pasted a second copy of components into paths).
  assert.equal(text.match(/^components:/gm).length, 1);
  assert.equal(text.match(/^ {4}Error400:/gm).length, 1);
});
