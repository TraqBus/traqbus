import { beforeEach, describe, expect, it, vi } from 'vitest';
import { act, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { App } from './App.tsx';
import { LangProvider } from './lang.tsx';

const defaultTrips = [{ tripId: 'trip-1', status: 'scheduled', studentIds: ['student-a'] }];
let tripRows: unknown[] = defaultTrips;
const trips = { ok: true, json: async () => ({ trips: tripRows }) };
let delays: unknown[] = [];

// Route fetch by URL + method so the geolocation-driven recordFix call (fired from a
// callback, not in order) resolves correctly.
let panic: unknown[] = [];
let marks: (init: { method?: string; body?: string }) => Promise<unknown> | unknown = () => ({ ok: true, json: async () => ({ state: 'boarded', at: 1 }) });
function routedFetch() {
  return vi.fn(async (url: string, init?: { method?: string }) => {
    if (url.includes('/delay')) {
      const { minutes } = JSON.parse((init as { body?: string }).body ?? '{}');
      delays.push({ url, minutes });
      return { ok: true, json: async () => ({ tripId: 'trip-1', status: 'scheduled', delay: minutes ? { minutes, note: null, reportedAt: 'x' } : null }) };
    }
    if (url.includes('/start')) return { ok: true, json: async () => ({ status: 'active', captureSession: 'sess-1' }) };
    if (url.includes('/fixes')) return { ok: true, json: async () => ({ outcome: 'recorded' }) };
    if (url.includes('/end')) return { ok: true, json: async () => ({ status: 'completed' }) };
    if (url.includes('/attendance') && init?.method === 'POST') return marks(init);
    if (url.includes('/attendance')) return { ok: true, json: async () => ({ students: [{ studentId: 'student-a', rosterNumber: '12', name: 'Asha Verma', class: '6-A', state: null, at: null }, { studentId: 'student-b', rosterNumber: '13', state: null, at: null }] }) };
    if (url.includes('/v1/trips?')) return trips;
    if (url.includes('/v1/incidents')) return { ok: true, json: async () => ({ incidents: panic }) };
    throw new Error(`unexpected ${init?.method} ${url}`);
  });
}

let geoSuccess: ((position: { coords: { latitude: number; longitude: number }; timestamp: number }) => void) | null;

beforeEach(() => {
  vi.restoreAllMocks();
  panic = [];
  tripRows = defaultTrips;
  delays = [];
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
  it('marks a student boarded at once and keeps the mark while offline', async () => {
    const sent: string[] = [];
    let offline = true;
    marks = init => {
      if (offline) throw new TypeError('fetch failed');
      const { kind, recordedAt } = JSON.parse(init.body ?? '{}');
      sent.push(kind);
      return { ok: true, json: async () => ({ state: kind, at: recordedAt }) };
    };
    vi.stubGlobal('fetch', routedFetch());
    render(<LangProvider><App /></LangProvider>);
    await screen.findByRole('option', { name: /trip-1/ });
    await userEvent.click(screen.getByRole('button', { name: /Start trip/ }));
    await userEvent.click(await screen.findByRole('button', { name: 'Mark Asha Verma (6-A): Boarded' }));
    expect(screen.getByText('On bus')).toBeTruthy();
    expect(screen.getByText('Roll 13')).toBeTruthy(); // no name in the roster: the roll number
    expect(await screen.findByText(/Marks waiting for signal: 1\./)).toBeTruthy();
    offline = false;
    await userEvent.click(screen.getByRole('button', { name: 'Mark Asha Verma (6-A): Dropped off' }));
    await waitFor(() => expect(sent).toEqual(['boarded', 'dropped']));
    expect(screen.getByText('Dropped off')).toBeTruthy();
    await waitFor(() => expect(screen.queryByText(/waiting for signal/)).toBeNull());
    expect(screen.getByText('Dropped off')).toBeTruthy(); // the server's answer, not just the local mark

    // The same screen in Hindi, and the choice is remembered.
    await userEvent.selectOptions(screen.getByLabelText('Language'), 'hi');
    expect(screen.getByText('उतर गया')).toBeTruthy();
    expect(screen.getByText('बच्चे (बस में: 0)')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'यात्रा खत्म करें' })).toBeTruthy();
    expect(localStorage.getItem('traqbus.crew.lang')).toBe('hi');
    localStorage.removeItem('traqbus.crew.lang');
  });

  it('shows a panic on this bus during the trip, with a call to 112, in English and Hindi', async () => {
    panic = [{ id: 'inc1', registration: 'DL01AB1234', tripId: 'trip-1', openedAt: '2026-12-12T02:00:00Z', lastPressAt: '2026-12-12T02:01:00Z', presses: 2, acknowledgedAt: '2026-12-12T02:02:00Z' }];
    vi.stubGlobal('fetch', routedFetch());
    render(<LangProvider><App /></LangProvider>);
    await screen.findByRole('option', { name: /trip-1/ });
    expect(screen.queryByRole('alert', { name: /Panic/ })).toBeNull();
    await userEvent.click(screen.getByRole('button', { name: /Start trip/ }));
    const alert = await screen.findByRole('alert', { name: 'Panic button pressed on this bus' });
    expect(alert.textContent).toContain('The school office has seen it.');
    expect(screen.getByRole('link', { name: 'Call 112' }).getAttribute('href')).toBe('tel:112');
    await userEvent.selectOptions(screen.getByLabelText('Language'), 'hi');
    expect(screen.getByRole('alert', { name: 'इस बस में पैनिक बटन दबाया गया' })).toBeTruthy();
    expect(screen.getByRole('link', { name: '112 पर फ़ोन करें' })).toBeTruthy();
    localStorage.removeItem('traqbus.crew.lang');
  });

  it('lists a trip, starts it, streams a fix, and ends it', async () => {
    vi.stubGlobal('fetch', routedFetch());
    render(<LangProvider><App /></LangProvider>);

    await screen.findByRole('option', { name: /trip-1/ });
    await userEvent.click(screen.getByRole('button', { name: /Start trip/ }));

    await waitFor(() => expect(geoSuccess).toBeTruthy());
    await act(async () => { geoSuccess!({ coords: { latitude: 26, longitude: 75 }, timestamp: 1000 }); });

    expect(await screen.findByText('Locations sent: 1')).toBeTruthy();

    await userEvent.click(screen.getByRole('button', { name: 'End trip' }));
    expect(await screen.findByText(/Trip ended/)).toBeTruthy();
  });

  it('checks in, shows the stops, and sends an SOS with the last position', async () => {
    const other = routedFetch();
    const sos: unknown[] = [];
    vi.stubGlobal('confirm', () => true);
    vi.stubGlobal('fetch', vi.fn(async (url: string, init?: { method?: string; body?: string }) => {
      if (url.endsWith('/v1/duty')) return { ok: true, json: async () => (init?.method === 'POST' ? { checkedInAt: '2026-12-20T01:30:00Z' } : { checkedInAt: null,
        school: { name: 'DPS', phone: null, emergencyPhone: '9876543210' }, trips: [{ tripId: 'trip-1', stops: [{ id: 'p', name: 'Park Gate', time: '07:20' }] }] }) };
      if (url.endsWith('/v1/incidents') && init?.method === 'POST') {
        sos.push(JSON.parse(init.body!));
        return sos.length > 1 ? { ok: true, json: async () => ({ incident: { id: 'i', presses: 1 } }) } : { ok: false, status: 500, json: async () => ({}) };
      }
      return other(url, init);
    }));
    render(<LangProvider><App /></LangProvider>);
    expect(await screen.findByText('Park Gate, 07:20')).toBeTruthy();
    await userEvent.click(screen.getByRole('button', { name: 'I am on duty today' }));
    expect(await screen.findByText(/On duty since/)).toBeTruthy();
    expect(screen.queryByRole('button', { name: /SOS/ })).toBeNull(); // only while a trip runs
    await userEvent.click(screen.getByRole('button', { name: 'Start trip and share location' }));
    const button = await screen.findByRole('button', { name: 'SOS: alert the school office' });
    await act(async () => { geoSuccess?.({ coords: { latitude: 28.6, longitude: 77.2 }, timestamp: 1000 }); });
    await userEvent.click(button);
    expect(await screen.findByText(/the SOS may NOT have arrived/)).toBeTruthy();
    await userEvent.click(button);
    expect(await screen.findByText(/SOS sent/)).toBeTruthy();
    expect(sos).toEqual([{ tripId: 'trip-1', latitude: 28.6, longitude: 77.2 }, { tripId: 'trip-1', latitude: 28.6, longitude: 77.2 }]);
  });

  it('warns when the child has no trips that day', async () => {
    vi.stubGlobal('fetch', vi.fn(async (url: string) => ({ ok: !url.includes('/v1/duty'), json: async () => ({ trips: [] }) })));
    render(<LangProvider><App /></LangProvider>);
    expect(await screen.findByText(/No trips assigned/)).toBeTruthy();
  });

  it('surfaces a start error (e.g. role or conflict)', async () => {
    vi.stubGlobal('fetch', vi.fn(async (url: string) => {
      if (url.includes('/v1/trips?')) return trips;
      return { ok: false, status: 409, json: async () => ({}) };
    }));
    render(<LangProvider><App /></LangProvider>);
    await screen.findByRole('option', { name: /trip-1/ });
    await userEvent.click(screen.getByRole('button', { name: /Start trip/ }));
    expect(await screen.findByText(/409/)).toBeTruthy();
  });

  it('does not start a cancelled trip and says why', async () => {
    tripRows = [{ tripId: 'trip-1', status: 'cancelled', studentIds: [] }];
    vi.stubGlobal('fetch', routedFetch());
    render(<LangProvider><App /></LangProvider>);
    await screen.findByRole('option', { name: /trip-1 \(Cancelled/ });
    expect((screen.getByRole('button', { name: /Start trip/ }) as HTMLButtonElement).disabled).toBe(true);
    expect(screen.getByText('The school cancelled this trip. It cannot be started.')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Report delay' })).toBeNull();
  });

  it('reports a delay from the trip screen', async () => {
    tripRows = [{ tripId: 'trip-1', status: 'scheduled', studentIds: [], delay: { minutes: 10, reportedAt: 'x' } }];
    vi.stubGlobal('fetch', routedFetch());
    render(<LangProvider><App /></LangProvider>);
    expect(await screen.findByText('Reported late: about 10 min')).toBeTruthy();
    await userEvent.click(screen.getByRole('button', { name: 'Report delay' }));
    await userEvent.selectOptions(screen.getByLabelText('Minutes late'), '20');
    await userEvent.click(screen.getByRole('button', { name: 'Send delay' }));
    expect(await screen.findByText('Delay of about 20 min sent. Parents will be told.')).toBeTruthy();
    await userEvent.click(screen.getByRole('button', { name: 'Back on time' }));
    expect(await screen.findByText('Delay cleared.')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Back on time' })).toBeNull();
    expect(delays).toEqual([{ url: '/v1/trips/trip-1/delay', minutes: 20 }, { url: '/v1/trips/trip-1/delay', minutes: 0 }]);
  });
});
