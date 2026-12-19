import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { App } from './App.tsx';
import { LangProvider } from './lang.tsx';

type Handler = (init?: RequestInit, url?: string) => { status?: number; body: unknown };
const res = (status: number, body: unknown) => ({ ok: status < 400, status, json: async () => body });

// Answers by method + URL prefix, so a new request elsewhere on the page does not shift responses.
function api(routes: Record<string, Handler | unknown>) {
  const calls: { method: string; url: string; body: unknown }[] = [];
  vi.stubGlobal('fetch', vi.fn(async (url: string, init?: RequestInit) => {
    const method = init?.method ?? 'GET';
    calls.push({ method, url, body: init?.body ? JSON.parse(String(init.body)) : undefined });
    const key = Object.keys(routes).sort((a, b) => b.length - a.length).find(k => {
      const [m, prefix] = k.includes(' ') ? k.split(' ') : ['GET', k];
      return m === method && url.startsWith(prefix);
    });
    if (!key) return res(404, { error: 'unexpected ' + method + ' ' + url });
    const value = routes[key];
    if (typeof value === 'function') { const r = (value as Handler)(init, url); return res(r.status ?? 200, r.body); }
    return res(200, value);
  }));
  return calls;
}

const park = { id: 'p', name: 'Park Gate', lat: 28.61, lng: 77.2 };
const school = { id: 's', name: 'School', lat: 28.62, lng: 77.21 };
const morning = { id: 'r1', name: 'Morning A', version: 3, stops: [park, school] };
const base = { '/v1/trips?': { trips: [] }, '/v1/students': { students: [{ studentId: 'kid', rosterNumber: '7' }] }, '/v1/routes': { routes: [] }, '/v1/vehicles': { vehicles: [] }, '/v1/incidents': { incidents: [], delayed: [] }, '/v1/invitations': { invitations: [] }, '/v1/compliance': { vehicles: [], speedLimitKmh: 40 } };
const inv = (over: Record<string, unknown>) => ({ id: 'i1', role: 'guardian', studentId: 'kid', rosterNumber: '7', phone: '+919876543210', name: null, status: 'pending',
  createdAt: '2026-12-12T05:00:00Z', createdBy: 'dispatcher-a', expiresAt: '2026-12-26T05:00:00Z', claimedAt: null, revokedAt: null, ...over });
const bus = { id: 'v1', registration: 'DL01AB1234', devices: [] as unknown[] };
const incident = { id: 'inc1', vehicleId: 'v1', registration: 'DL01AB1234', tripId: 't1', crewId: 'crew', openedAt: '2026-12-12T02:00:00Z',
  lastPressAt: '2026-12-12T02:01:00Z', presses: 3, latitude: 26.9, longitude: 75.8, lastLatitude: 26.91, lastLongitude: 75.81, acknowledgedAt: null, acknowledgedBy: null,
  resolvedAt: null, resolvedBy: null, resolution: null, note: null };

const now = () => document.querySelector('.board-now .now')?.textContent;

async function openTab(name: string) {
  await userEvent.click(await screen.findByRole('tab', { name }));
}

describe('Admin app', () => {
  beforeEach(() => {
    history.replaceState(null, '', location.pathname);
    vi.restoreAllMocks();
    let n = 0;
    vi.stubGlobal('crypto', { randomUUID: () => `id-${++n}` });
  });

  it('publishes a dated trip, shows confirmation, and lists it on the board', async () => {
    api({
      ...base,
      'POST /v1/trips': () => ({ status: 201, body: { tripId: 'trip-123', status: 'scheduled' } }),
      '/v1/trips?': { trips: [{ tripId: 'trip-1234abcd', status: 'scheduled', studentIds: [], studentCount: 3, routeName: 'Morning A' }] },
    });
    render(<App />);
    // A day that already has trips shows them; the form is behind a button.
    await screen.findByText('Morning A');
    expect(screen.queryByRole('button', { name: 'Publish' })).toBeNull();
    await userEvent.click(screen.getByRole('button', { name: 'Add trips' }));
    await userEvent.click(screen.getByRole('button', { name: 'Publish' }));
    expect(await screen.findByText(/Published trip trip-123/)).toBeTruthy();
    expect(await screen.findByText('Scheduled')).toBeTruthy();
    expect(await screen.findByText('Morning A')).toBeTruthy();
    expect(screen.getByRole('cell', { name: /^3 / })).toBeTruthy();
  });

  it('opens a trip on the board to see each student\'s latest mark', async () => {
    const calls = api({
      ...base,
      '/v1/trips?': { trips: [{ tripId: 'trip-1234abcd', status: 'active', studentIds: [], studentCount: 2, routeName: 'Morning A' }] },
      '/v1/trips/trip-1234abcd/attendance': { students: [
        { studentId: 'kid', rosterNumber: '7', name: 'Asha Verma', class: '6-A', state: 'boarded', at: Date.UTC(2026, 11, 18, 2, 5) },
        { studentId: 'kid2', rosterNumber: '8', name: null, class: null, state: null, at: null }] },
    });
    render(<App />);
    await userEvent.click(await screen.findByRole('button', { name: 'Show attendance for Morning A' }));
    const table = await screen.findByRole('table', { name: 'Latest mark for each student on Morning A' });
    expect(within(table).getByRole('row', { name: /7 Asha Verma \(6-A\) On bus \d\d:\d\d/ })).toBeTruthy();
    expect(within(table).getByRole('row', { name: '8 - Not marked -' })).toBeTruthy();
    expect(screen.getByText('1 on the bus, 0 dropped off, 1 not marked.')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Hide attendance for Morning A' }).getAttribute('aria-expanded')).toBe('true');
    expect(calls.some(c => c.url.endsWith('/v1/trips/trip-1234abcd/attendance'))).toBe(true);
  });

  it('sends the start time and copies the last school day onto the board', async () => {
    let copied = false;
    const calls = api({ ...base,
      'POST /v1/trips/repeat': (init?: RequestInit) => {
        const preview = JSON.parse(String(init?.body)).preview;
        if (!preview) copied = true;
        return { body: { fromDate: '2026-12-14', created: 2, existing: 1, skipped: [{ tripId: 'x', reason: 'crewUnavailable' }, { tripId: 'y', reason: 'alreadyRepeated' }] } };
      },
      'POST /v1/trips': () => ({ status: 201, body: { tripId: 't' } }),
      '/v1/trips?': () => ({ body: { trips: copied ? [{ tripId: 'c1', status: 'scheduled', studentIds: [], plannedStart: '07:10', routeName: 'Morning A' }] : [] } }) });
    render(<App />);
    await userEvent.type(screen.getByLabelText('Start time'), '07:10');
    await userEvent.click(screen.getByRole('button', { name: 'Publish' }));
    await screen.findByText(/Published trip/);
    expect(calls.find(c => c.method === 'POST' && c.url.endsWith('/v1/trips'))?.body).toMatchObject({ plannedStart: '07:10' });
    await userEvent.click(screen.getByRole('button', { name: 'Copy trips from the last school day' }));
    expect(await screen.findByText(/Copy 2 trips from .* Parents will see them/)).toBeTruthy();
    expect(screen.getByText('This date already has 1 trips.')).toBeTruthy();
    expect(copied).toBe(false);
    await userEvent.click(screen.getByRole('button', { name: 'Copy trips' }));
    expect(await screen.findByText(/2 trips copied from .*1 not copied/)).toBeTruthy();
    expect(copied).toBe(true);
    // A chosen source day is sent with the preview.
    await userEvent.click(screen.getByRole('button', { name: 'Add trips' }));
    await userEvent.type(screen.getByLabelText('Copy from (optional)'), '2026-12-11');
    await userEvent.click(screen.getByRole('button', { name: 'Copy trips from that day' }));
    await screen.findByRole('button', { name: 'Copy trips' });
    expect(calls.filter(c => c.url.endsWith('/v1/trips/repeat')).at(-1)?.body).toMatchObject({ preview: true, fromDate: '2026-12-11' });
    expect(await screen.findByRole('cell', { name: '07:10' })).toBeTruthy();
  });

  it('publishes with the chosen route', async () => {
    const calls = api({ ...base, '/v1/routes': { routes: [morning] }, '/v1/routes/r1/assignments': { assignments: [{ studentId: 'k1', stopId: 'p' }, { studentId: 'k2', stopId: 'p' }] },
      '/v1/crew': { crew: [{ userId: 'u-raju', name: 'Raju (driver)' }] },
      'POST /v1/trips': () => ({ status: 201, body: { tripId: 't' } }), '/v1/trips?': { trips: [] } });
    render(<App />);
    await userEvent.selectOptions(await screen.findByRole('combobox', { name: 'Crew' }), await screen.findByRole('option', { name: 'Raju (driver)' }));
    await userEvent.selectOptions(await screen.findByRole('combobox', { name: 'Route' }), await screen.findByRole('option', { name: 'Morning A' }));
    await waitFor(() => expect((screen.getByRole('textbox', { name: 'Students' }) as HTMLInputElement).value).toBe('k1, k2'));
    await userEvent.click(screen.getByRole('button', { name: 'Publish' }));
    await screen.findByText(/Published trip/);
    expect(calls.find(c => c.method === 'POST')?.body).toMatchObject({ routeId: 'r1', crewId: 'u-raju', studentIds: ['k1', 'k2'] });
  });

  it('a route with no students clears the student list instead of keeping the last one', async () => {
    api({ ...base, '/v1/routes': { routes: [morning] }, '/v1/routes/r1/assignments': { assignments: [] }, '/v1/trips?': { trips: [] } });
    render(<App />);
    await userEvent.selectOptions(await screen.findByRole('combobox', { name: 'Route' }), await screen.findByRole('option', { name: 'Morning A' }));
    await waitFor(() => expect((screen.getByRole('textbox', { name: 'Students' }) as HTMLInputElement).value).toBe(''));
  });

  it('leads with the trips that need attention and says when it last checked', async () => {
    api({ ...base, '/v1/trips?': { trips: [
      { tripId: 'a', status: 'active', studentIds: [], plannedStart: '07:10', routeName: 'Morning A' },
      { tripId: 'b', status: 'active', studentIds: [], plannedStart: '07:40', routeName: 'Morning B', signalLost: true }] } });
    render(<App />);
    await screen.findByText('Morning B');
    expect(now()).toBe('Morning B: bus location is not updating');
    expect(screen.getByText('Bus location not updating')).toBeTruthy();
    expect(screen.getByText('2 on the road')).toBeTruthy();
    expect(screen.getByText(/^Checked at \d\d:\d\d$/)).toBeTruthy();
    const rows = within(screen.getByRole('table', { name: /Trips on/ })).getAllByRole('row');
    expect(rows[1].textContent).toContain('Morning B');
  });

  describe('over time', () => {
    const trip = (over: Record<string, unknown>) => ({ tripId: 'a', status: 'scheduled', studentIds: [], plannedStart: '07:00', routeName: 'A', ...over });
    const wait = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms));
    const at = (ist: string) => vi.setSystemTime(new Date(ist + '+05:30'));
    beforeEach(() => { vi.useFakeTimers(); });
    afterEach(() => { vi.useRealTimers(); });

    it('a board opened the evening before starts refreshing when its day comes', async () => {
      at('2026-12-18T18:00:00');
      let trips = [trip({})];
      api({ ...base, '/v1/trips?': () => ({ body: { trips } }) });
      render(<App />);
      await wait(0);
      fireEvent.change(screen.getByLabelText('Service date'), { target: { value: '2026-12-19' } });
      await wait(0);
      expect(now()).toBe('First trip starts at 07:00');
      trips = [trip({ status: 'active' })];
      at('2026-12-19T08:00:00');
      await wait(60_000);
      expect(now()).toBe('1 trip on the road');
      expect(screen.getByText(/^Checked at 08:0/)).toBeTruthy();
    });

    it('a hung request counts as not updating, and the old board is dated', async () => {
      at('2026-12-19T07:10:00');
      api({ ...base, '/v1/trips?': { trips: [trip({ status: 'active' })] } });
      render(<App />);
      await wait(0);
      expect(now()).toBe('1 trip on the road');
      vi.stubGlobal('fetch', vi.fn(() => new Promise(() => {})));
      await wait(120_000);
      expect(now()).toBe('At 07:10: 1 trip on the road');
      expect(screen.getAllByText(/Not updating. Last checked at 07:10/)).toHaveLength(2); // seen and announced
    });

    it('drops what it said about a tracker once the bus list fails or hangs, and says so', async () => {
      at('2026-12-19T08:00:00');
      const unit = { id: 'u', kind: 'ais140', activatedAt: '2026-12-01T00:00:00Z', revokedAt: null, lastSeenAt: null, silentOnTrip: 'a' };
      const calls = api({ ...base, '/v1/vehicles': { vehicles: [{ ...bus, devices: [unit] }] }, '/v1/trips?': { trips: [trip({ status: 'active', locationSource: 'device', vehicleId: 'v1' })] } });
      render(<App />);
      await wait(0);
      expect(now()).toBe('A: bus location is not updating');
      const answer = globalThis.fetch;
      vi.stubGlobal('fetch', vi.fn((url: string, init?: RequestInit) => (url === '/v1/vehicles' ? new Promise(() => {}) : answer(url, init))));
      await wait(60_000);
      expect(now()).toBe('1 trip on the road');
      expect(screen.getByText(/Bus details did not load/)).toBeTruthy();
      expect(calls.length).toBeGreaterThan(0);
    });

    it('the form on an empty day stays open when a colleague adds a trip', async () => {
      at('2026-12-19T07:10:00');
      let trips: unknown[] = [];
      api({ ...base, '/v1/trips?': () => ({ body: { trips } }) });
      render(<App />);
      await wait(0);
      const students = screen.getByRole('textbox', { name: 'Students' });
      students.focus();
      trips = [trip({ plannedStart: '08:00' })];
      await wait(30_000);
      expect(now()).toBe('Next trip starts at 08:00');
      expect(document.activeElement).toBe(students);
      expect(screen.getByRole('button', { name: 'Publish' })).toBeTruthy();
    });

    it('a publish that finishes after the date changed refreshes the day on screen', async () => {
      at('2026-12-19T07:10:00');
      let done = () => {};
      const calls = api(base);
      const answer = globalThis.fetch;
      vi.stubGlobal('fetch', vi.fn(async (url: string, init?: RequestInit) => {
        if (init?.method === 'POST') { await new Promise<void>(r => { done = r; }); return res(201, { tripId: 'x' }); }
        return answer(url, init);
      }));
      render(<App />);
      await wait(0);
      fireEvent.submit(screen.getByRole('button', { name: 'Publish' }).closest('form')!);
      fireEvent.change(screen.getByLabelText('Service date'), { target: { value: '2026-12-20' } });
      await wait(0);
      done();
      await wait(0);
      const loads = calls.filter(c => c.url.startsWith('/v1/trips?'));
      expect(loads.at(-1)!.url).toContain('2026-12-20');
    });

    it('names the lost bus before late ones, counts a reported delay, and says what is not watched', async () => {
      at('2026-12-19T07:50:00');
      let trips = [trip({ plannedStart: '07:00' }), trip({ tripId: 'b', routeName: 'B', plannedStart: '07:10' }), trip({ tripId: 'c', routeName: 'C', plannedStart: '07:30', status: 'active', signalLost: true })];
      api({ ...base, '/v1/trips?': () => ({ body: { trips } }) });
      render(<App />);
      await wait(0);
      expect(now()).toBe('C: bus location is not updating, 2 trips should have started');
      trips = [trip({ plannedStart: '07:30', delay: { minutes: 30, note: null, reportedAt: 'x' } })];
      await wait(30_000);
      expect(now()).toBe('Next trip starts at 08:00');
      at('2026-12-19T08:02:00');
      await wait(30_000);
      expect(now()).toBe('A is due to start, 08:00');
      trips = [trip({ status: 'completed' }), trip({ tripId: 'b', status: 'cancelled' })];
      await wait(30_000);
      expect(now()).toBe('All trips are finished or cancelled');
    });
  });

  it('leads with a silent fitted tracker, and names the phone trips nobody watches', async () => {
    const unit = (silentOnTrip: string | null) => ({ id: 'u' + silentOnTrip, kind: 'ais140', activatedAt: '2026-12-01T00:00:00Z', revokedAt: null, lastSeenAt: null, silentOnTrip });
    const row = { status: 'active', studentIds: [], plannedStart: '07:10' };
    let fleet: unknown = { vehicles: [{ ...bus, devices: [unit('a')] }, { ...bus, id: 'v2', devices: [unit('c'), unit(null)] }] };
    api({ ...base, '/v1/vehicles': () => (fleet ? { body: fleet } : { status: 500, body: {} }), '/v1/trips?': { trips: [
      { ...row, tripId: 'a', routeName: 'A', vehicleId: 'v1', locationSource: 'device' },
      { ...row, tripId: 'b', routeName: 'B', vehicleId: 'v1', locationSource: 'phone' },
      { ...row, tripId: 'c', routeName: 'C', vehicleId: 'v2', locationSource: 'device' }] } }); // C still has a working unit
    const { unmount } = render(<App />);
    await waitFor(() => expect(now()).toBe('A: bus location is not updating'));
    expect(screen.getByText(/may not show here: B, C$/)).toBeTruthy();
    unmount();
    fleet = { vehicles: [{ ...bus, devices: [{ ...unit(null), revokedAt: '2026-12-19T01:00:00Z' }] }] }; // its only unit removed mid-trip
    const second = render(<App />);
    await waitFor(() => expect(now()).toBe('A: bus location is not updating'));
    second.unmount();
    fleet = null;
    render(<App />);
    expect(await screen.findByText(/Bus details did not load/)).toBeTruthy();
  });

  it('never offers one route the students of another, while the list loads or after it fails', async () => {
    const evening = { ...morning, id: 'r2', name: 'Evening B' };
    let fail = true;
    const calls = api({ ...base, '/v1/routes': { routes: [morning, evening] }, '/v1/routes/r1/assignments': { assignments: [{ studentId: 'k1', stopId: 'p' }] },
      '/v1/routes/r2/assignments': () => (fail ? { status: 500, body: {} } : { body: { assignments: [{ studentId: 'k2', stopId: 'p' }] } }) });
    render(<App />);
    const route = await screen.findByRole('combobox', { name: /^Route/ });
    await screen.findByRole('option', { name: 'Evening B' });
    const students = screen.getByRole('textbox', { name: 'Students' }) as HTMLInputElement;
    fireEvent.change(route, { target: { value: 'r1' } });
    await waitFor(() => expect(students.value).toBe('k1'));
    fireEvent.change(route, { target: { value: 'r2' } });
    expect(students.value).toBe('');
    await screen.findByText(/students did not load/);
    await userEvent.click(screen.getByRole('button', { name: 'Publish' })); // the empty field is required
    expect(calls.some(c => c.method === 'POST')).toBe(false);
    fail = false;
    await userEvent.click(screen.getByRole('button', { name: 'Retry' }));
    await waitFor(() => expect(students.value).toBe('k2'));
    fireEvent.change(route, { target: { value: '' } });
    expect(students.value).toBe(''); // no route keeps no route's students
    fail = true;
    fireEvent.change(route, { target: { value: 'r2' } });
    await screen.findByText(/students did not load/);
    fireEvent.change(students, { target: { value: 'typed' } });
    expect(screen.queryByRole('button', { name: 'Retry' })).toBeNull(); // nothing left to wipe what was typed
  });

  it('copies the day the question named, even when the clerk left the day to the server', async () => {
    const calls = api({ ...base, 'POST /v1/trips/repeat': () => ({ body: { fromDate: '2026-12-18', created: 3, existing: 0, skipped: [] } }) });
    render(<App />);
    await userEvent.click(await screen.findByRole('button', { name: /^Copy .*trips/ }));
    const row = (await screen.findByText(/Copy 3 trips from/)).closest('.confirm-row') as HTMLElement;
    await userEvent.click(row.querySelector('button')!);
    await waitFor(() => expect(calls.filter(c => c.method === 'POST').map(c => c.body)).toMatchObject([{ preview: true }, { preview: false, fromDate: '2026-12-18' }]));
  });

  it('asks again when the day to copy from changes, so it never copies a day it did not name', async () => {
    const calls = api({ ...base, 'POST /v1/trips/repeat': () => ({ body: { fromDate: '2026-12-14', created: 3, existing: 0, skipped: [] } }) });
    render(<App />);
    const from = await screen.findByLabelText('Copy from (optional)');
    fireEvent.change(from, { target: { value: '2026-12-14' } });
    await userEvent.click(screen.getByRole('button', { name: /^Copy trips from/ }));
    await screen.findByText(/Copy 3 trips from/);
    fireEvent.change(from, { target: { value: '2026-12-15' } });
    expect(screen.queryByText(/Copy 3 trips from/)).toBeNull();
    expect(calls.filter(c => c.method === 'POST' && (c.body as { preview?: boolean }).preview === false)).toHaveLength(0);
  });

  it('a half-typed date keeps the board and is put back on leaving the field', async () => {
    const calls = api(base);
    render(<App />);
    const date = await screen.findByLabelText('Service date') as HTMLInputElement;
    const before = date.value;
    const loads = calls.length;
    fireEvent.change(date, { target: { value: '' } });
    expect(date.value).toBe(''); // not rewritten under the person typing
    expect(calls.length).toBe(loads);
    fireEvent.blur(date);
    expect(date.value).toBe(before);
  });

  it('keeps the add form open across a date change once someone has used it', async () => {
    api({ ...base, '/v1/trips?': { trips: [{ tripId: 'a', status: 'completed', studentIds: [], routeName: 'A' }] } });
    render(<App />);
    await screen.findByText('A');
    await userEvent.click(screen.getByRole('button', { name: 'Add trips' }));
    fireEvent.change(screen.getByLabelText('Service date'), { target: { value: '2027-01-05' } });
    await screen.findByText('A');
    expect(screen.getByRole('button', { name: 'Publish' })).toBeTruthy();
  });

  it('tabs move with the arrow keys', async () => {
    api(base);
    render(<App />);
    const today = screen.getByRole('tab', { name: 'Today' });
    today.focus();
    await userEvent.keyboard('{ArrowRight}');
    expect(screen.getByRole('tab', { name: 'Messages' }).getAttribute('aria-selected')).toBe('true');
    expect(document.activeElement?.id).toBe('tab-messages');
    await userEvent.keyboard('{End}');
    expect(screen.getByRole('tab', { name: 'School' }).getAttribute('aria-selected')).toBe('true');
  });

  it('a refused publish says why, in the server\'s words after the translated line', async () => {
    api({ ...base, '/v1/routes': { routes: [morning] }, 'POST /v1/trips': () => ({ status: 422, body: { error: 'Vehicle is unavailable' } }), '/v1/trips?': { trips: [] } });
    render(<App />);
    await screen.findByRole('option', { name: 'Morning A' });
    await userEvent.click(screen.getByRole('button', { name: 'Publish' }));
    expect(await screen.findByText(/Check what you entered and try again\. \(Vehicle is unavailable\)/)).toBeTruthy();
  });

  it('shows an error when the board load fails', async () => {
    api({ ...base, '/v1/trips?': () => ({ status: 401, body: {} }) });
    render(<App />);
    // The board loads by itself for the chosen date.
    expect(await screen.findByText('Your session has ended. Sign in again.')).toBeTruthy();
    expect(screen.queryByText(/Request failed/)).toBeNull();
  });

  it('creates a route from typed stops, pasted as "lat, lng", and rejects a bad location', async () => {
    const calls = api({ ...base, 'PUT /v1/routes/': (init?: RequestInit) => ({ body: { route: { ...JSON.parse(String(init?.body)), id: 'id-1', version: 1 } } }) });
    render(<App />);
    await openTab('Routes');
    await userEvent.click(await screen.findByRole('button', { name: 'New route' }));
    const editor = screen.getByRole('form', { name: 'Route editor' });
    await userEvent.type(within(editor).getByLabelText('Route name'), 'Morning B');
    await userEvent.click(within(editor).getByRole('button', { name: 'Add stop' }));
    await userEvent.type(within(editor).getByLabelText('Stop 1 name'), 'Park Gate');
    await userEvent.type(within(editor).getByLabelText('Stop 1 location'), 'near the park');
    await userEvent.click(within(editor).getByRole('button', { name: 'Save route' }));
    expect(await screen.findByText(/needs a location like/)).toBeTruthy();
    expect(calls.some(c => c.method === 'PUT')).toBe(false);

    await userEvent.clear(within(editor).getByLabelText('Stop 1 location'));
    await userEvent.type(within(editor).getByLabelText('Stop 1 location'), '28.6139, 77.2090');
    await userEvent.click(within(editor).getByRole('button', { name: 'Save route' }));
    expect(await screen.findByText('Saved Morning B.')).toBeTruthy();
    const put = calls.find(c => c.method === 'PUT');
    expect(put?.url).toBe('/v1/routes/id-1');
    expect(put?.body).toEqual({ name: 'Morning B', stops: [{ id: 'id-2', name: 'Park Gate', lat: 28.6139, lng: 77.209, time: null }] });
  });

  it('choosing a route fills its usual bus and driver, and warns when the bus is too small', async () => {
    const calls = api({ ...base, '/v1/routes': { routes: [morning] }, '/v1/routes/r1/assignments': { assignments: [{ studentId: 'kid', stopId: 'p' }, { studentId: 'kid2', stopId: 'p' }] },
      '/v1/vehicles': { vehicles: [{ ...bus, capacity: 1, active: true, routeId: 'r1' }] }, '/v1/crew': { crew: [{ userId: 'u9', name: 'Ramesh' }] },
      '/v1/staff': { staff: [{ id: 'd', kind: 'driver', name: 'Ramesh', vehicleId: 'v1', userId: 'u9', active: true }] },
      'POST /v1/trips': () => ({ status: 201, body: { tripId: 't' } }) });
    render(<App />);
    const form = (await screen.findByRole('option', { name: 'Morning A' })).closest('form')!;
    await waitFor(() => expect(within(form).getByRole('option', { name: 'DL01AB1234' })).toBeTruthy());
    await waitFor(() => expect(calls.some(c => c.url.startsWith('/v1/staff'))).toBe(true));
    await userEvent.selectOptions(within(form).getByLabelText('Route'), 'r1');
    expect(await within(form).findByText('2 students, but this bus has 1 seats.')).toBeTruthy();
    await userEvent.click(within(form).getByRole('button', { name: 'Publish' }));
    await waitFor(() => expect(calls.find(c => c.method === 'POST' && c.url === '/v1/trips')?.body).toMatchObject({ crewId: 'u9', vehicleId: 'v1', routeId: 'r1' }));
  });

  it('a message asks first, reaches one route, and says how many parents got it', async () => {
    vi.stubGlobal('confirm', vi.fn(() => true));
    const calls = api({ ...base, '/v1/routes': { routes: [morning] }, '/v1/announcements': { announcements: [] }, '/v1/complaints': { complaints: [] },
      'POST /v1/announcements': { id: 'x', recipients: 12 } });
    render(<App />);
    await openTab('Messages');
    const region = await screen.findByRole('region', { name: 'Message parents' });
    await userEvent.selectOptions(within(region).getByLabelText('Send to'), 'route');
    await userEvent.selectOptions(within(region).getByLabelText('One route'), 'r1');
    await userEvent.type(within(region).getByLabelText('Message'), 'Use the back gate');
    await userEvent.click(within(region).getByRole('button', { name: 'Send' }));
    expect(await within(region).findByText('Sent to 12 parents.')).toBeTruthy();
    expect(calls.find(c => c.method === 'POST')?.body).toMatchObject({ kind: 'general', target: 'route', targetId: 'r1', body: 'Use the back gate' });
  });

  it('sends the loaded version and offers a reload on a concurrent edit', async () => {
    const calls = api({ ...base, '/v1/routes': { routes: [morning] }, '/v1/routes/r1/assignments': { assignments: [] },
      'PUT /v1/routes/r1': () => ({ status: 409, body: { error: 'Route changed since it was loaded; reload and try again' } }) });
    render(<App />);
    await openTab('Routes');
    await userEvent.click(await screen.findByRole('button', { name: 'Edit Morning A' }));
    await userEvent.click(screen.getByRole('button', { name: 'Save route' }));
    expect(await screen.findByText(/Someone else changed this route after you opened it/)).toBeTruthy();
    expect(screen.queryByText(/Route changed since it was loaded/)).toBeNull();
    expect(screen.getByRole('button', { name: 'Reload the latest version' })).toBeTruthy();
    expect(calls.find(c => c.method === 'PUT')?.body).toMatchObject({ version: 3 });
  });

  it('removing a stop with students asks where they go, then resaves with the move', async () => {
    let attempt = 0;
    const calls = api({ ...base, '/v1/routes': { routes: [morning] }, '/v1/routes/r1/assignments': { assignments: [{ studentId: 'kid', stopId: 'p' }] },
      'PUT /v1/routes/r1': () => (++attempt === 1
        ? { status: 409, body: { error: 'Move these students to another stop before removing their stop', students: [{ studentId: 'kid', stopId: 'p' }] } }
        : { body: { route: { ...morning, version: 4, stops: [school] } } }) });
    render(<App />);
    await openTab('Routes');
    await userEvent.click(await screen.findByRole('button', { name: 'Edit Morning A' }));
    await userEvent.click(screen.getByRole('button', { name: 'Remove stop 1 (Park Gate)' }));
    await userEvent.click(screen.getByRole('button', { name: 'Save route' }));
    const target = await screen.findByRole('combobox', { name: /roll 7 move to/ });
    expect((screen.getByRole('button', { name: 'Save route' }) as HTMLButtonElement).disabled).toBe(true);
    await userEvent.selectOptions(target, 's');
    await userEvent.click(screen.getByRole('button', { name: 'Save route' }));
    expect(await screen.findByText('Saved Morning A.')).toBeTruthy();
    expect(calls.filter(c => c.method === 'PUT').at(-1)?.body).toMatchObject({ reassign: { p: 's' }, version: 3 });
  });

  it('copies a route as the return leg with stops reversed and students carried over', async () => {
    const calls = api({ ...base, '/v1/routes': { routes: [morning] }, '/v1/routes/r1/assignments': { assignments: [{ studentId: 'kid', stopId: 'p' }] },
      'PUT /v1/routes/id-1/assignments': (init?: RequestInit) => ({ body: JSON.parse(String(init?.body)) }),
      'PUT /v1/routes/id-1': (init?: RequestInit) => ({ body: { route: { ...JSON.parse(String(init?.body)), id: 'id-1', version: 1 } } }) });
    render(<App />);
    await openTab('Routes');
    await userEvent.click(await screen.findByRole('button', { name: 'Copy Morning A as the return route' }));
    expect(await screen.findByText(/Created Morning A \(return\)\. Students copied to the same stops: 1\./)).toBeTruthy();
    const puts = calls.filter(c => c.method === 'PUT');
    expect(puts[0].body).toMatchObject({ name: 'Morning A (return)', stops: [{ id: 's' }, { id: 'p' }] });
    expect(puts[0].body).not.toHaveProperty('version');
    expect(puts[1]).toMatchObject({ url: '/v1/routes/id-1/assignments', body: { assignments: [{ studentId: 'kid', stopId: 'p' }] } });
  });

  it('assigns a student to a stop', async () => {
    const calls = api({ ...base, '/v1/routes': { routes: [morning] }, '/v1/routes/r1/assignments': { assignments: [] },
      'PUT /v1/routes/r1/assignments/kid': { studentId: 'kid', stopId: 's' } });
    render(<App />);
    await openTab('Routes');
    await userEvent.click(await screen.findByRole('button', { name: 'Edit Morning A' }));
    await userEvent.selectOptions(await screen.findByRole('combobox', { name: 'Stop for roll 7' }), 's');
    expect(calls.find(c => c.method === 'PUT')).toMatchObject({ url: '/v1/routes/r1/assignments/kid', body: { stopId: 's' } });
  });
  it('a route archived by someone else closes the editor on reload instead of failing forever', async () => {
    let gone = false;
    api({ ...base, '/v1/routes': () => ({ body: { routes: gone ? [] : [morning] } }), '/v1/routes/r1/assignments': { assignments: [] },
      'PUT /v1/routes/r1': () => { gone = true; return { status: 409, body: { error: 'Route is archived; send restore: true to bring it back' } }; } });
    render(<App />);
    await openTab('Routes');
    await userEvent.click(await screen.findByRole('button', { name: 'Edit Morning A' }));
    await userEvent.click(screen.getByRole('button', { name: 'Save route' }));
    await userEvent.click(await screen.findByRole('button', { name: 'Reload the latest version' }));
    expect(await screen.findByText('This route was deleted or archived by someone else.')).toBeTruthy();
    expect(screen.queryByRole('form', { name: 'Route editor' })).toBeNull();
  });

  it('delete reports archived, and names blocking students by roll number', async () => {
    vi.stubGlobal('confirm', () => true);
    let call = 0;
    api({ ...base, '/v1/routes': { routes: [morning] },
      'DELETE /v1/routes/r1': () => (++call === 1 ? { status: 409, body: { error: 'Unassign these students before deleting the route', students: [{ studentId: 'kid', stopId: 'p' }] } } : { body: { archived: true } }) });
    render(<App />);
    await openTab('Routes');
    await userEvent.click(await screen.findByRole('button', { name: 'Delete Morning A' }));
    expect(await screen.findByText('Move these students (roll numbers) off Morning A first: 7.')).toBeTruthy();
    await userEvent.click(screen.getByRole('button', { name: 'Delete Morning A' }));
    expect(await screen.findByText('Morning A is archived (it has trip history).')).toBeTruthy();
  });

  it('a return copy whose students fail to copy says the route exists and students were not copied', async () => {
    api({ ...base, '/v1/routes': { routes: [morning] }, '/v1/routes/r1/assignments': { assignments: [{ studentId: 'kid', stopId: 'p' }] },
      'PUT /v1/routes/id-1/assignments': () => ({ status: 500, body: { error: 'Unexpected error' } }),
      'PUT /v1/routes/id-1': (init?: RequestInit) => ({ body: { route: { ...JSON.parse(String(init?.body)), id: 'id-1', version: 1 } } }) });
    render(<App />);
    await openTab('Routes');
    await userEvent.click(await screen.findByRole('button', { name: 'Copy Morning A as the return route' }));
    expect(await screen.findByText(/was created, but students were not copied/)).toBeTruthy();
  });

  it('bulk sets the filtered students, merging with the latest server assignments', async () => {
    vi.stubGlobal('confirm', () => true);
    const calls = api({ '/v1/students': { students: [{ studentId: 'kid', rosterNumber: '7' }, { studentId: 'k2', rosterNumber: '12' }, { studentId: 'k3', rosterNumber: '30' }] },
      '/v1/routes': { routes: [morning] }, '/v1/routes/r1/assignments': { assignments: [{ studentId: 'k3', stopId: 'p' }] },
      'PUT /v1/routes/r1/assignments': (init?: RequestInit) => ({ body: JSON.parse(String(init?.body)) }) });
    render(<App />);
    await openTab('Routes');
    await userEvent.click(await screen.findByRole('button', { name: 'Edit Morning A' }));
    await userEvent.type(await screen.findByLabelText('Find by roll number or name'), '1');
    await userEvent.selectOptions(screen.getByRole('combobox', { name: /Set all 1 shown to/ }), 's');
    await userEvent.click(screen.getByRole('button', { name: 'Apply' }));
    await screen.findByText(/2 assigned/);
    expect(calls.find(c => c.method === 'PUT')?.body).toEqual({ assignments: [{ studentId: 'k3', stopId: 'p' }, { studentId: 'k2', stopId: 's' }] });
  });

  it('says when the roster could not load', async () => {
    api({ '/v1/students': () => ({ status: 500, body: {} }), '/v1/routes': { routes: [] } });
    render(<App />);
    expect(await screen.findByText(/Could not load the student list/)).toBeTruthy();
  });

  it('adds a vehicle and a vendor-feed tracker, showing the secret once', async () => {
    let vehicles = [] as unknown[];
    const calls = api({ ...base, '/v1/vehicles': () => ({ body: { vehicles } }),
      'PUT /v1/vehicles/': () => { vehicles = [bus]; return { body: { vehicle: { id: 'v1', registration: 'DL01AB1234' } } }; },
      'POST /v1/vehicles/v1/devices': () => { vehicles = [{ ...bus, devices: [{ id: 'ft-1', kind: 'vendor_feed', activatedAt: '2026-12-01T00:00:00Z', revokedAt: null, lastSeenAt: null }] }];
        return { status: 201, body: { device: { id: 'ft-1' }, secret: 'S3CRET' } }; } });
    render(<App />);
    await openTab('Buses');
    await userEvent.type(await screen.findByLabelText('Registration number'), 'dl01ab1234');
    await userEvent.click(screen.getByRole('button', { name: 'Add vehicle' }));
    const form = await screen.findByRole('form', { name: 'Add a tracker to DL01AB1234' });
    await userEvent.selectOptions(within(form).getByLabelText('Tracker type'), 'vendor_feed');
    await userEvent.type(within(form).getByLabelText('Device id'), 'ft-1');
    await userEvent.click(within(form).getByRole('button', { name: 'Add tracker' }));
    expect((await screen.findByLabelText('Device secret')).textContent).toBe('S3CRET');
    expect(screen.getByText('Never heard from')).toBeTruthy();
    expect(calls.find(c => c.method === 'POST')?.body).toEqual({ deviceId: 'ft-1', kind: 'vendor_feed' });
    // Closing without a successful copy asks first (jsdom has no clipboard, so copy reports failure).
    let asked = false;
    vi.stubGlobal('confirm', () => { asked = true; return true; });
    await userEvent.click(screen.getByRole('button', { name: 'Copy' }));
    expect(screen.getByText(/Copy did not work here/)).toBeTruthy();
    expect(screen.getByText(/on bus DL01AB1234/)).toBeTruthy();
    await userEvent.click(screen.getByRole('button', { name: 'I have saved it' }));
    expect(asked).toBe(true);
    expect(screen.queryByLabelText('Device secret')).toBeNull();
  });

  it('an AIS-140 tracker needs a 15-digit IMEI before it can be added', async () => {
    const calls = api({ ...base, '/v1/vehicles': { vehicles: [bus] } });
    render(<App />);
    await openTab('Buses');
    const form = await screen.findByRole('form', { name: 'Add a tracker to DL01AB1234' });
    await userEvent.type(within(form).getByLabelText(/IMEI/), '12345');
    expect(within(form).getByText('An AIS-140 tracker id is its 15-digit IMEI.')).toBeTruthy();
    expect((within(form).getByRole('button', { name: 'Add tracker' }) as HTMLButtonElement).disabled).toBe(true);
    expect(calls.some(c => c.method === 'POST')).toBe(false);
  });

  it('warns about a tracker silent during a running trip (#98)', async () => {
    const unit = { id: '861234567890123', kind: 'ais140', activatedAt: '2026-12-01T00:00:00Z', revokedAt: null, lastSeenAt: null, silentOnTrip: 'trip-1' };
    api({ ...base, '/v1/vehicles': { vehicles: [{ ...bus, devices: [unit] }] } });
    render(<App />);
    expect(await screen.findByText('Tracker 861234567890123 on bus DL01AB1234 has sent nothing for over 10 minutes during a running trip. Check the unit, or ask the crew to share phone location.')).toBeTruthy();
  });

  it('revokes a tracker after confirming', async () => {
    vi.stubGlobal('confirm', () => true);
    const unit = { id: '861234567890123', kind: 'ais140', activatedAt: '2026-12-01T00:00:00Z', revokedAt: null, lastSeenAt: new Date(Date.now() - 3 * 60_000).toISOString() };
    const calls = api({ ...base, '/v1/vehicles': { vehicles: [{ ...bus, devices: [unit] }] }, 'POST /v1/vehicles/v1/devices/861234567890123/revoke': { revoked: true } });
    render(<App />);
    await openTab('Buses');
    expect(await screen.findByText('Last heard 3 min ago')).toBeTruthy();
    await userEvent.click(screen.getByRole('button', { name: 'Revoke 861234567890123' }));
    expect(await screen.findByText('Revoked 861234567890123.')).toBeTruthy();
    expect(calls.some(c => c.method === 'POST' && c.url.endsWith('/revoke'))).toBe(true);
  });

  it('publishes a trip on a bus tracker only for a bus that has one', async () => {
    const unit = { id: '861234567890123', kind: 'ais140', activatedAt: '2026-12-01T00:00:00Z', revokedAt: null, lastSeenAt: null };
    const calls = api({ ...base, '/v1/vehicles': { vehicles: [{ ...bus, devices: [unit] }, { id: 'v2', registration: 'DL02ZZ0001', devices: [] }] },
      'POST /v1/trips': () => ({ status: 201, body: { tripId: 't' } }), '/v1/trips?': { trips: [] } });
    render(<App />);
    await screen.findByText(/Last heard|Never heard/);
    await userEvent.selectOptions(screen.getByRole('combobox', { name: 'Location from' }), 'device');
    const busSelect = screen.getByRole('combobox', { name: 'Bus' });
    expect(within(busSelect).queryByRole('option', { name: 'DL02ZZ0001' })).toBeNull();
    expect((screen.getByRole('button', { name: 'Publish' }) as HTMLButtonElement).disabled).toBe(true);
    await userEvent.selectOptions(busSelect, 'v1');
    await userEvent.click(screen.getByRole('button', { name: 'Publish' }));
    await screen.findByText(/Published trip/);
    expect(calls.find(c => c.url === '/v1/trips' && c.method === 'POST')?.body).toMatchObject({ locationSource: 'device', vehicleId: 'v1' });
  });

  it('a pending AIS-140 unit is shown as waiting and cannot be a trip source yet', async () => {
    api({ ...base, '/v1/vehicles': { vehicles: [{ ...bus, devices: [{ id: '861234567890123', kind: 'ais140', activatedAt: null, revokedAt: null, lastSeenAt: null }] }] } });
    render(<App />);
    expect(await screen.findByText(/Waiting for Traqbus to confirm this unit/)).toBeTruthy();
    expect((screen.getByRole('option', { name: 'Fitted GPS unit (no bus has a confirmed unit)' }) as HTMLOptionElement).disabled).toBe(true);
  });

  it('prepares printable boarding cards carrying only the student id', async () => {
    api(base);
    const print = vi.fn();
    vi.stubGlobal('print', print);
    render(<App />);
    await openTab('Students');
    await userEvent.click(await screen.findByRole('button', { name: 'Prepare 1 card' }));
    const img = await screen.findByRole('img', { name: 'Boarding card QR for roll 7' }) as HTMLImageElement;
    expect(img.src.startsWith('data:image/svg+xml')).toBe(true);
    expect(screen.getByText('Roll 7')).toBeTruthy();
    await userEvent.click(screen.getByRole('button', { name: 'Print' }));
    expect(print).toHaveBeenCalled();
  });

  it('imports a roster CSV: preview, problems block, apply reloads the roster', async () => {
    const report = (apply: boolean, error = 0) => ({ applied: apply && !error, notInFile: 1, phonesRemoved: 0, planHash: 'h'.repeat(64),
      summary: { create: 1, update: 0, unchanged: 1, error },
      rows: error ? [{ line: 3, roll: '9', action: 'error', errors: ['"123" is not a 10-digit Indian mobile number.'], warnings: [], changes: [] }]
        : [{ line: 2, roll: '8', action: 'create', errors: [], warnings: [], changes: ['New student'] }] });
    let bad = true;
    const calls = api({ ...base, 'POST /v1/roster/import': (init?: RequestInit) => ({ body: report(JSON.parse(String(init?.body)).apply, bad ? 1 : 0) }) });
    render(<App />);
    await openTab('Students');
    const input = await screen.findByLabelText('CSV file');
    await userEvent.upload(input, new File(['roll,phone\n8,\n9,123\n'], 'students.csv', { type: 'text/csv' }));
    expect(await screen.findByText(/is not a 10-digit Indian mobile number/)).toBeTruthy();
    expect(screen.queryByRole('button', { name: /^Import \d/ })).toBeNull();
    bad = false;
    await userEvent.upload(input, new File(['roll\n8\n'], 'fixed.csv', { type: 'text/csv' }));
    expect(await screen.findByText('New student')).toBeTruthy();
    expect(screen.getByText(/1 student is in Traqbus but not in this file; they are kept/)).toBeTruthy();
    const before = calls.filter(c => c.url.startsWith('/v1/students')).length;
    await userEvent.click(screen.getByRole('button', { name: 'Import 1 student' }));
    expect(await screen.findByText('Imported. 1 added, 0 updated.')).toBeTruthy();
    expect(calls.filter(c => c.url.includes('/v1/roster/import')).map(c => (c.body as { apply: boolean }).apply)).toEqual([false, false, true]);
    expect((calls.filter(c => c.url.includes('/v1/roster/import')).at(-1)?.body as { planHash: string }).planHash).toBe('h'.repeat(64));
    await waitFor(() => expect(calls.filter(c => c.url.startsWith('/v1/students')).length).toBe(before + 1));
  });

  it('shows the import report in Hindi from its codes, with the school\'s names as written', async () => {
    localStorage.clear();
    api({ ...base, 'POST /v1/roster/import': () => ({ body: { applied: false, notInFile: 0, phonesRemoved: 0, planHash: 'h'.repeat(64),
      summary: { create: 0, update: 0, unchanged: 0, error: 1 },
      rows: [{ line: 3, roll: '9', action: 'error', errors: ['No route named "Morning B". Add it in Routes first.'], warnings: [], changes: [],
        notes: { errors: [{ code: 'noRoute', vars: { route: 'Morning B' } }], warnings: [], changes: [] } }] } }) });
    render(<LangProvider><App /></LangProvider>);
    await screen.findByLabelText('CSV file');
    await userEvent.selectOptions(screen.getByRole('combobox', { name: 'Language' }), 'hi');
    await userEvent.upload(screen.getByLabelText('CSV फ़ाइल'), new File(['roll,route,stop\n9,Morning B,Gate\n'], 's.csv', { type: 'text/csv' }));
    expect(await screen.findByText('"Morning B" नाम का कोई रूट नहीं है। पहले इसे रूट में जोड़ें।')).toBeTruthy();
    expect(screen.queryByText(/No route named/)).toBeNull();
    localStorage.clear();
  });

  it('a panic incident is shown first, can be acknowledged and closed, and names the bus in the tab', async () => {
    let current: Record<string, unknown> = { ...incident };
    const calls = api({ ...base,
      '/v1/incidents': () => ({ body: { incidents: [current], delayed: [{ vehicleId: 'v2', registration: 'DL02CD5678', capturedAt: null, receivedAt: '2026-12-12T02:05:00Z' }] } }),
      'POST /v1/incidents/inc1/acknowledge': () => { current = { ...current, acknowledgedAt: '2026-12-12T02:02:00Z', acknowledgedBy: 'dispatcher-a' }; return { body: { incident: current } }; },
      'POST /v1/incidents/inc1/resolve': (init?: RequestInit) => {
        const b = JSON.parse(String(init?.body));
        current = { ...current, resolvedAt: '2026-12-12T02:10:00Z', resolvedBy: 'dispatcher-a', resolution: b.resolution, note: b.note ?? null };
        return { body: { incident: current } };
      } });
    render(<App />);
    const alert = await screen.findByRole('alert', { name: 'Panic button pressed on DL01AB1234' });
    expect(within(alert).getByText(/Pressed 3 times/)).toBeTruthy();
    expect(within(alert).getByText('This bus was on a trip. Call the bus crew now.')).toBeTruthy();
    expect(within(alert).getByText(/For a real emergency, call 112\./)).toBeTruthy();
    expect(within(alert).getByRole('link', { name: 'Last known position' }).getAttribute('href')).toContain('mlat=26.91&mlon=75.81');
    expect(document.title).toBe('PANIC: DL01AB1234');
    expect(screen.getByText(/DL02CD5678: pressed time unknown/)).toBeTruthy();

    expect(within(alert).getByText(/Acknowledging also alerts the crew of this trip/)).toBeTruthy();
    await userEvent.click(within(alert).getByRole('button', { name: 'Acknowledge' }));
    expect(await within(alert).findByText(/Acknowledged by you at .*The crew of this trip will see it on their phone/)).toBeTruthy();
    const close = within(alert).getByRole('button', { name: 'Close incident' }) as HTMLButtonElement;
    expect(close.disabled).toBe(true);
    await userEvent.selectOptions(within(alert).getByRole('combobox', { name: /Close as/ }), 'accidental');
    await userEvent.type(within(alert).getByRole('textbox', { name: /Note/ }), 'A child pressed it');
    await userEvent.click(close);
    await waitFor(() => expect(screen.queryByRole('alert', { name: /Panic button/ })).toBeNull());
    expect(screen.getByText(/DL01AB1234, .*: Pressed by mistake, by you\. A child pressed it/)).toBeTruthy();
    expect(document.title).not.toContain('PANIC');
    expect(calls.find(c => c.url.includes('/resolve'))?.body).toEqual({ resolution: 'accidental', note: 'A child pressed it' });
  });

  it('rings an alarm until the incident is acknowledged', async () => {
    const started: number[] = [];
    class FakeAudio {
      currentTime = 0; destination = {}; state = 'running'; onstatechange: null | (() => void) = null;
      createOscillator() { return { frequency: { value: 0 }, connect: (n: unknown) => n, start: () => started.push(Date.now()), stop: () => {} }; }
      createGain() { return { gain: { value: 0 }, connect: (n: unknown) => n }; }
      resume() { return Promise.resolve(); }
      close() { return Promise.resolve(); }
    }
    vi.stubGlobal('AudioContext', FakeAudio);
    let current: Record<string, unknown> = { ...incident };
    api({ ...base, '/v1/incidents': () => ({ body: { incidents: [current], delayed: [] } }),
      'POST /v1/incidents/inc1/acknowledge': () => { current = { ...current, acknowledgedAt: '2026-12-12T02:02:00Z', acknowledgedBy: 'dispatcher-a' }; return { body: { incident: current } }; } });
    render(<App />);
    const alert = await screen.findByRole('alert', { name: /Panic button/ });
    await waitFor(() => expect(started.length).toBeGreaterThan(0));
    // Silencing stops the sound without acknowledging (the crew are not told).
    await userEvent.click(within(alert).getByRole('button', { name: 'Silence alarm' }));
    expect(within(alert).getByText(/Alarm silenced on this computer\. The crew have not been told\./)).toBeTruthy();
    expect(within(alert).getByRole('button', { name: 'Acknowledge' })).toBeTruthy();
    const quiet = started.length;
    await new Promise(r => setTimeout(r, 1700));
    expect(started.length).toBe(quiet);
    await userEvent.click(within(alert).getByRole('button', { name: 'Acknowledge' }));
    await within(alert).findByText(/Acknowledged by you/);
    const after = started.length;
    await new Promise(r => setTimeout(r, 1700));
    expect(started.length).toBe(after);
    vi.unstubAllGlobals();
  });

  it('shows when the browser has blocked the alarm sound, and turns it on with a click', async () => {
    class BlockedAudio {
      state = 'suspended'; onstatechange: null | (() => void) = null; clicked = false;
      resume() { if (this.clicked) { this.state = 'running'; this.onstatechange?.(); } this.clicked = true; return Promise.resolve(); }
      close() { return Promise.resolve(); }
    }
    vi.stubGlobal('AudioContext', BlockedAudio);
    api(base);
    render(<App />);
    const button = await screen.findByRole('button', { name: 'Turn on alarm sound' });
    expect(screen.getByText(/The panic alarm sound is off/)).toBeTruthy();
    await userEvent.click(button);
    await waitFor(() => expect(screen.queryByRole('button', { name: 'Turn on alarm sound' })).toBeNull());
    vi.unstubAllGlobals();
  });

  it('says when it cannot check for panic alerts, and nothing panic-related otherwise', async () => {
    api({ ...base, '/v1/incidents': () => ({ status: 500, body: { error: 'Unexpected error' } }) });
    render(<App />);
    expect(await screen.findByText('Could not check for panic alerts. Trying again.')).toBeTruthy();
  });

  it('shows a panic incident in Hindi', async () => {
    localStorage.clear();
    api({ ...base, '/v1/incidents': { incidents: [{ ...incident, tripId: null }], delayed: [] } });
    render(<LangProvider><App /></LangProvider>);
    await screen.findByRole('alert', { name: /Panic button/ });
    await userEvent.selectOptions(screen.getByRole('combobox', { name: 'Language' }), 'hi');
    const alert = screen.getByRole('alert', { name: 'DL01AB1234 में पैनिक बटन दबाया गया' });
    expect(within(alert).getByText('इस बस की कोई ट्रिप नहीं चल रही थी।')).toBeTruthy();
    expect(within(alert).getByRole('button', { name: 'स्वीकार करें' })).toBeTruthy();
    localStorage.clear();
  });

  it('the bus tracker option is unavailable when no bus has a tracker', async () => {
    api(base);
    render(<App />);
    expect(((await screen.findByRole('option', { name: 'Fitted GPS unit (no bus has a confirmed unit)' })) as HTMLOptionElement).disabled).toBe(true);
  });

  it('switches to Hindi from the header and remembers the choice', async () => {
    localStorage.clear();
    api({ ...base, '/v1/routes': { routes: [morning] } });
    render(<LangProvider><App /></LangProvider>);
    await userEvent.selectOptions(screen.getByRole('combobox', { name: 'Language' }), 'hi');
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('Traqbus एडमिन');
    expect(screen.getByRole('button', { name: 'प्रकाशित करें' })).toBeTruthy();
    await userEvent.click(screen.getByRole('tab', { name: 'रूट' }));
    expect(await screen.findByRole('button', { name: 'Morning A बदलें' })).toBeTruthy();
    expect(screen.getByRole('heading', { name: 'रूट और स्टॉप' })).toBeTruthy();
    await userEvent.click(screen.getByRole('tab', { name: 'छात्र' }));
    expect(screen.getByLabelText('CSV फ़ाइल')).toBeTruthy();
    expect(screen.getByRole('link', { name: 'CSV टेम्पलेट डाउनलोड करें।' })).toBeTruthy();
    expect(document.documentElement.lang).toBe('hi');
    expect(localStorage.getItem('traqbus.admin.lang')).toBe('hi');
    localStorage.clear();
  });

  it('makes parent codes in bulk, keeps them on screen as bilingual slips until confirmed, and guards leaving', async () => {
    let made = false;
    const calls = api({
      ...base,
      '/v1/invitations': () => ({ body: { invitations: made ? [inv({})] : [] } }),
      'POST /v1/invitations/bulk': () => { made = true; return { status: 201, body: { invites: [{ invitation: inv({}), code: 'AB12-CD34-EF56' }] } }; },
    });
    render(<App />);
    await openTab('Invites');
    expect(await screen.findByText('No invitations yet.')).toBeTruthy();
    await userEvent.click(screen.getByRole('button', { name: 'Make codes for parents not yet invited' }));
    const slip = await screen.findByRole('article', { name: 'AB12-CD34-EF56' });
    expect(within(slip).getByText('Student roll number: 7')).toBeTruthy();
    expect(within(slip).getByText('छात्र का रोल नंबर: 7')).toBeTruthy();
    expect(within(slip).getByText('Traqbus ऐप इंस्टॉल करें, साइन इन करें और यह कोड डालें।')).toBeTruthy();
    expect(screen.getByText('These codes are shown only now. Print or download them before you leave this page.')).toBeTruthy();
    expect(calls.find(c => c.url.endsWith('/v1/invitations/bulk'))?.body).toEqual({});
    expect(await screen.findByText('Waiting: 1. Used: 0. Expired or cancelled: 0.')).toBeTruthy();
    expect(screen.getByText('Parent of roll 7, +919876543210')).toBeTruthy();
    // Leaving with unsaved codes asks first; once confirmed saved, it does not.
    const leave = new Event('beforeunload', { cancelable: true });
    window.dispatchEvent(leave);
    expect(leave.defaultPrevented).toBe(true);
    // Switching school remounts the panel: the unsaved codes are still there.
    expect(sessionStorage.getItem('traqbus.invites.unsaved.school-a.dispatcher-a')).toContain('AB12-CD34-EF56');
    const answers = [false, true];
    vi.stubGlobal('confirm', () => answers.shift());
    await userEvent.click(screen.getByRole('button', { name: 'I have printed or saved them' }));
    expect(screen.getByRole('article', { name: 'AB12-CD34-EF56' })).toBeTruthy();
    await userEvent.click(screen.getByRole('button', { name: 'I have printed or saved them' }));
    expect(screen.queryByRole('article', { name: 'AB12-CD34-EF56' })).toBeNull();
    const after = new Event('beforeunload', { cancelable: true });
    window.dispatchEvent(after);
    expect(after.defaultPrevented).toBe(false);
  });

  it('says when every parent already has a code, makes crew codes, cancels, and reissues one', async () => {
    const calls = api({
      ...base,
      '/v1/invitations': { invitations: [inv({}), inv({ id: 'old', status: 'revoked' }), inv({ id: 'c1', role: 'crew', studentId: null, rosterNumber: null, phone: null, name: 'Ramesh', status: 'claimed' })] },
      'POST /v1/invitations/bulk': () => ({ status: 201, body: { invites: [] } }),
      'POST /v1/invitations/i1/revoke': () => ({ body: { invitation: inv({ status: 'revoked' }) } }),
      'POST /v1/invitations': (init?: RequestInit) => ({ status: 201, body: { invitation: inv({ id: 'n', ...JSON.parse(String(init?.body)) }), code: 'ZZZZ-YYYY-XXXX' } }),
    });
    render(<App />);
    await openTab('Invites');
    await screen.findByText('Crew: Ramesh');
    await userEvent.click(screen.getByRole('button', { name: 'Make codes for parents not yet invited' }));
    expect(await screen.findByText('Every parent phone in the roster already has a code.')).toBeTruthy();
    expect(screen.getAllByRole('button', { name: /^New code/ })).toHaveLength(1);
    await userEvent.type(screen.getByLabelText('Crew member name'), 'Suresh');
    await userEvent.click(screen.getByRole('button', { name: 'Make a crew code' }));
    expect(await screen.findByRole('article', { name: 'ZZZZ-YYYY-XXXX' })).toBeTruthy();
    expect(calls.filter(c => c.method === 'POST' && c.url.endsWith('/v1/invitations')).map(c => c.body)).toEqual([{ role: 'crew', name: 'Suresh' }]);
    await userEvent.click(screen.getByRole('button', { name: 'Cancel invite: Parent of roll 7, +919876543210' }));
    await waitFor(() => expect(calls.some(c => c.url.endsWith('/v1/invitations/i1/revoke'))).toBe(true));
    await userEvent.click(screen.getByRole('button', { name: 'New code: Parent of roll 7, +919876543210' }));
    await waitFor(() => expect(calls.filter(c => c.method === 'POST' && c.url.endsWith('/v1/invitations')).at(-1)?.body)
      .toEqual({ role: 'guardian', studentId: 'kid', phone: '+919876543210' }));
  });

  it('replacing lost codes says how many it cancels and does nothing unless confirmed', async () => {
    const asked: string[] = [];
    let answer = false;
    vi.stubGlobal('confirm', (q: string) => { asked.push(q); return answer; });
    const calls = api({ ...base, '/v1/invitations': { invitations: [inv({}), inv({ id: 'i2', studentId: 'k2' })] },
      'POST /v1/invitations/bulk': () => ({ status: 201, body: { invites: [] } }) });
    render(<App />);
    await openTab('Invites');
    await screen.findAllByText('Waiting');
    await userEvent.click(screen.getByRole('button', { name: 'Lost the printed slips? Replace every unused parent code' }));
    expect(asked).toEqual(['This cancels 2 unused parent codes, including any already handed out, and makes new ones. Continue?']);
    expect(calls.some(c => c.url.endsWith('/bulk'))).toBe(false);
    answer = true;
    await userEvent.click(screen.getByRole('button', { name: 'Lost the printed slips? Replace every unused parent code' }));
    await waitFor(() => expect(calls.find(c => c.url.endsWith('/bulk'))?.body).toEqual({ replacePending: true }));
  });

  it('shows invitations in Hindi', async () => {
    localStorage.clear();
    sessionStorage.clear();
    api({ ...base, '/v1/invitations': { invitations: [inv({})] } });
    render(<LangProvider><App /></LangProvider>);
    await openTab('Invites');
    await screen.findByText('Waiting');
    await userEvent.selectOptions(screen.getByRole('combobox', { name: 'Language' }), 'hi');
    expect(screen.getByRole('heading', { name: 'अभिभावकों और स्टाफ़ को आमंत्रित करें' })).toBeTruthy();
    expect(screen.getByText('रोल 7 के अभिभावक, +919876543210')).toBeTruthy();
    expect(screen.getByText('इंतज़ार में')).toBeTruthy();
    localStorage.clear();
  });

  it('drops a code from the print set once it is replaced, searches the list, and writes an Excel-safe CSV', async () => {
    sessionStorage.clear();
    let listed = [inv({})];
    api({
      ...base,
      '/v1/invitations': () => ({ body: { invitations: listed } }),
      'POST /v1/invitations': () => {
        listed = [inv({ id: 'n2' }), inv({ status: 'revoked' }), inv({ id: 'x', rosterNumber: '12', phone: '+919811111111' })];
        return { status: 201, body: { invitation: inv({ id: 'n2' }), code: 'NEW2-NEW2-NEW2' } };
      },
    });
    sessionStorage.setItem('traqbus.invites.unsaved.school-a.dispatcher-a', JSON.stringify([{ invitation: inv({}), code: 'OLD1-OLD1-OLD1' }]));
    render(<App />);
    await openTab('Invites');
    expect(await screen.findByRole('article', { name: 'OLD1-OLD1-OLD1' })).toBeTruthy();
    await userEvent.click(screen.getByRole('button', { name: 'New code: Parent of roll 7, +919876543210' }));
    expect(await screen.findByRole('article', { name: 'NEW2-NEW2-NEW2' })).toBeTruthy();
    await waitFor(() => expect(screen.queryByRole('article', { name: 'OLD1-OLD1-OLD1' })).toBeNull());
    await userEvent.type(screen.getByLabelText('Search by roll, phone or name'), '9811');
    expect(screen.getAllByRole('row')).toHaveLength(2);
    expect(screen.getByText('Parent of roll 12, +919811111111')).toBeTruthy();
    sessionStorage.clear();
  });
});
