import { beforeEach, describe, expect, it, vi } from 'vitest';
import { endTrip, listTrips, recordFix, setTokenSource, startTrip, type Identity } from './api.ts';

const id: Identity = { school: 'school-a', user: 'crew-a1' };

describe('crew api client', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllEnvs();
    setTokenSource(async () => null);
  });

  it('startTrip POSTs /start with the crew role header', async () => {
    const fetchMock = vi.fn().mockResolvedValue({ ok: true, json: async () => ({ status: 'active', captureSession: 'sess-1' }) });
    vi.stubGlobal('fetch', fetchMock);
    expect(await startTrip(id, 'trip-1')).toEqual({ status: 'active', captureSession: 'sess-1' });
    const [url, init] = fetchMock.mock.calls[0] as [string, { method: string; headers: Record<string, string> }];
    expect(url).toContain('/v1/trips/trip-1/start');
    expect(init.method).toBe('POST');
    expect(init.headers['x-test-role']).toBe('crew');
  });

  it('recordFix POSTs /fixes with the capture session and fix body', async () => {
    const fetchMock = vi.fn().mockResolvedValue({ ok: true, json: async () => ({ outcome: 'recorded' }) });
    vi.stubGlobal('fetch', fetchMock);
    const fix = { sequence: 1, latitude: 26, longitude: 75, capturedAt: 1000 };
    expect(await recordFix(id, 'trip-1', 'sess-1', fix)).toEqual({ outcome: 'recorded' });
    const [url, init] = fetchMock.mock.calls[0] as [string, { body: string }];
    expect(url).toContain('/v1/trips/trip-1/fixes');
    expect(JSON.parse(init.body)).toEqual({ captureSession: 'sess-1', ...fix });
  });

  it('endTrip POSTs /end with the final sequence', async () => {
    const fetchMock = vi.fn().mockResolvedValue({ ok: true, json: async () => ({ status: 'completed' }) });
    vi.stubGlobal('fetch', fetchMock);
    expect(await endTrip(id, 'trip-1', 'sess-1', 3)).toEqual({ status: 'completed' });
    const [, init] = fetchMock.mock.calls[0] as [string, { body: string }];
    expect(JSON.parse(init.body)).toEqual({ captureSession: 'sess-1', finalSequence: 3 });
  });

  it('listTrips GETs discovery with the serviceDate', async () => {
    const fetchMock = vi.fn().mockResolvedValue({ ok: true, json: async () => ({ trips: [{ tripId: 't1', status: 'scheduled', studentIds: [] }] }) });
    vi.stubGlobal('fetch', fetchMock);
    expect(await listTrips(id, '2026-11-28')).toEqual([{ tripId: 't1', status: 'scheduled', studentIds: [] }]);
    expect(fetchMock.mock.calls[0][0]).toContain('serviceDate=2026-11-28');
  });

  it('throws on a non-ok response', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: false, status: 409, json: async () => ({}) }));
    await expect(startTrip(id, 'trip-1')).rejects.toThrow(/409/);
  });

  it('prod build attaches the Clerk bearer, school, and crew role (no fixture headers)', async () => {
    vi.stubEnv('DEV', false);
    setTokenSource(async () => 'jwt-xyz');
    const fetchMock = vi.fn().mockResolvedValue({ ok: true, json: async () => ({ status: 'active', captureSession: 's' }) });
    vi.stubGlobal('fetch', fetchMock);
    await startTrip(id, 'trip-1');
    const init = fetchMock.mock.calls[0][1] as { headers: Record<string, string> };
    expect(init.headers.authorization).toBe('Bearer jwt-xyz');
    expect(init.headers['traqbus-role']).toBe('crew');
    expect(init.headers['traqbus-school']).toBe('school-a');
    expect(init.headers['x-test-user']).toBeUndefined();
  });

  it('prod build with no token yet sends no auth header (pre-flip default)', async () => {
    vi.stubEnv('DEV', false);
    setTokenSource(async () => null);
    const fetchMock = vi.fn().mockResolvedValue({ ok: true, json: async () => ({ status: 'active', captureSession: 's' }) });
    vi.stubGlobal('fetch', fetchMock);
    await startTrip(id, 'trip-1');
    const init = fetchMock.mock.calls[0][1] as { headers: Record<string, string> };
    expect(init.headers.authorization).toBeUndefined();
    expect(init.headers['x-test-user']).toBeUndefined();
  });
});
