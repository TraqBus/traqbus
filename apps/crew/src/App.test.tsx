import { beforeEach, describe, expect, it, vi } from 'vitest';
import { act, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { App } from './App.tsx';

const trips = { ok: true, json: async () => ({ trips: [{ tripId: 'trip-1', status: 'scheduled', studentIds: ['student-a'] }] }) };

// Route fetch by URL + method so the geolocation-driven recordFix call (fired from a
// callback, not in order) resolves correctly.
function routedFetch() {
  return vi.fn(async (url: string, init?: { method?: string }) => {
    if (url.includes('/start')) return { ok: true, json: async () => ({ status: 'active', captureSession: 'sess-1' }) };
    if (url.includes('/fixes')) return { ok: true, json: async () => ({ outcome: 'recorded' }) };
    if (url.includes('/end')) return { ok: true, json: async () => ({ status: 'completed' }) };
    if (url.includes('/v1/trips?')) return trips;
    throw new Error(`unexpected ${init?.method} ${url}`);
  });
}

let geoSuccess: ((position: { coords: { latitude: number; longitude: number }; timestamp: number }) => void) | null;

beforeEach(() => {
  vi.restoreAllMocks();
  geoSuccess = null;
  Object.defineProperty(globalThis.navigator, 'geolocation', {
    configurable: true,
    value: {
      watchPosition: vi.fn((success: typeof geoSuccess) => { geoSuccess = success; return 7; }),
      clearWatch: vi.fn(),
    },
  });
});

describe('Crew console', () => {
  it('lists a trip, starts it, streams a fix, and ends it', async () => {
    vi.stubGlobal('fetch', routedFetch());
    render(<App />);

    await screen.findByRole('option', { name: /trip-1/ });
    await userEvent.click(screen.getByRole('button', { name: /Start trip/ }));

    await waitFor(() => expect(geoSuccess).toBeTruthy());
    await act(async () => { geoSuccess!({ coords: { latitude: 26, longitude: 75 }, timestamp: 1000 }); });

    expect(await screen.findByText('1 location sent.')).toBeTruthy();

    await userEvent.click(screen.getByRole('button', { name: 'End trip' }));
    expect(await screen.findByText(/Trip ended/)).toBeTruthy();
  });

  it('warns when the child has no trips that day', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: true, json: async () => ({ trips: [] }) }));
    render(<App />);
    expect(await screen.findByText(/No trips assigned/)).toBeTruthy();
  });

  it('surfaces a start error (e.g. role or conflict)', async () => {
    vi.stubGlobal('fetch', vi.fn(async (url: string) => {
      if (url.includes('/v1/trips?')) return trips;
      return { ok: false, status: 409, json: async () => ({}) };
    }));
    render(<App />);
    await screen.findByRole('option', { name: /trip-1/ });
    await userEvent.click(screen.getByRole('button', { name: /Start trip/ }));
    expect(await screen.findByText(/409/)).toBeTruthy();
  });
});
