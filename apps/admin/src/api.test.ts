import { beforeEach, describe, expect, it, vi } from 'vitest';
import { listTrips, publishTrip, setTokenSource, type Identity } from './api.ts';

const id: Identity = { school: 'school-a', user: 'dispatcher-a', role: 'dispatcher' };

describe('api client', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllEnvs();
    setTokenSource(async () => null);
  });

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

  it('prod build attaches the Clerk bearer, school, and the actor role (no fixture headers)', async () => {
    vi.stubEnv('DEV', false);
    setTokenSource(async () => 'jwt-adm');
    const fetchMock = vi.fn().mockResolvedValue({ status: 201, json: async () => ({ tripId: 't1', status: 'scheduled' }) });
    vi.stubGlobal('fetch', fetchMock);
    await publishTrip(id, { tripId: 't1', serviceDate: '2026-11-28', crewId: 'crew-a', studentIds: ['s1'] });
    const init = fetchMock.mock.calls[0][1] as { headers: Record<string, string> };
    expect(init.headers.authorization).toBe('Bearer jwt-adm');
    expect(init.headers['traqbus-role']).toBe('dispatcher');
    expect(init.headers['traqbus-school']).toBe('school-a');
    expect(init.headers['x-test-user']).toBeUndefined();
  });

  it('prod build with no token yet sends no auth header (pre-flip default)', async () => {
    vi.stubEnv('DEV', false);
    setTokenSource(async () => null);
    const fetchMock = vi.fn().mockResolvedValue({ status: 201, json: async () => ({}) });
    vi.stubGlobal('fetch', fetchMock);
    await publishTrip(id, { tripId: 't1', serviceDate: '2026-11-28', crewId: 'crew-a', studentIds: ['s1'] });
    const init = fetchMock.mock.calls[0][1] as { headers: Record<string, string> };
    expect(init.headers.authorization).toBeUndefined();
    expect(init.headers['x-test-user']).toBeUndefined();
  });
});
