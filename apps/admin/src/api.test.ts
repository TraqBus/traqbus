import { beforeEach, describe, expect, it, vi } from 'vitest';
import { listTrips, publishTrip, type Identity } from './api.ts';

const id: Identity = { school: 'school-a', user: 'dispatcher-a', role: 'dispatcher' };

describe('api client', () => {
  beforeEach(() => vi.restoreAllMocks());

  it('publishTrip POSTs with fixture headers and returns status + body', async () => {
    const fetchMock = vi.fn().mockResolvedValue({ status: 201, json: async () => ({ tripId: 't1', status: 'scheduled' }) });
    vi.stubGlobal('fetch', fetchMock);
    const result = await publishTrip(id, { tripId: 't1', serviceDate: '2026-11-28', crewId: 'crew-a', studentIds: ['s1'] });
    expect(result).toEqual({ status: 201, body: { tripId: 't1', status: 'scheduled' } });
    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit & { headers: Record<string, string> }];
    expect(url).toContain('/v1/trips');
    expect(init.method).toBe('POST');
    expect(init.headers['x-test-role']).toBe('dispatcher');
    expect(JSON.parse(init.body as string).crewId).toBe('crew-a');
  });

  it('listTrips GETs discovery with the serviceDate and returns trips', async () => {
    const fetchMock = vi.fn().mockResolvedValue({ ok: true, status: 200, json: async () => ({ trips: [{ tripId: 't1', status: 'active', studentIds: [] }] }) });
    vi.stubGlobal('fetch', fetchMock);
    const trips = await listTrips(id, '2026-11-28');
    expect(trips).toEqual([{ tripId: 't1', status: 'active', studentIds: [] }]);
    expect(fetchMock.mock.calls[0][0]).toContain('serviceDate=2026-11-28');
  });

  it('listTrips throws on a non-ok response', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: false, status: 401, json: async () => ({}) }));
    await expect(listTrips(id, '2026-11-28')).rejects.toThrow(/401/);
  });
});
