import { beforeEach, describe, expect, it, vi } from 'vitest';
import { getSnapshot, listStudents, listTrips, type Identity } from './api.ts';

const id: Identity = { school: 'school-a', user: 'guardian-a1' };

describe('parent api client', () => {
  beforeEach(() => vi.restoreAllMocks());

  it('listStudents GETs /v1/students with the guardian role header', async () => {
    const fetchMock = vi.fn().mockResolvedValue({ ok: true, json: async () => ({ students: [{ studentId: 'student-a', rosterNumber: '042' }] }) });
    vi.stubGlobal('fetch', fetchMock);
    expect(await listStudents(id)).toEqual([{ studentId: 'student-a', rosterNumber: '042' }]);
    const [url, init] = fetchMock.mock.calls[0] as [string, { headers: Record<string, string> }];
    expect(url).toContain('/v1/students');
    expect(init.headers['x-test-role']).toBe('guardian');
  });

  it('listTrips GETs discovery with the serviceDate', async () => {
    const fetchMock = vi.fn().mockResolvedValue({ ok: true, json: async () => ({ trips: [{ tripId: 't1', status: 'active', studentIds: ['student-a'] }] }) });
    vi.stubGlobal('fetch', fetchMock);
    expect(await listTrips(id, '2026-11-28')).toEqual([{ tripId: 't1', status: 'active', studentIds: ['student-a'] }]);
    expect(fetchMock.mock.calls[0][0]).toContain('serviceDate=2026-11-28');
  });

  it('getSnapshot GETs the per-student snapshot', async () => {
    const snap = { status: 'active', freshness: 'fresh', latest: null };
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: true, json: async () => snap }));
    expect(await getSnapshot(id, 't1', 'student-a')).toEqual(snap);
  });

  it('throws on a non-ok response', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: false, status: 404, json: async () => ({}) }));
    await expect(listStudents(id)).rejects.toThrow(/404/);
  });
});
