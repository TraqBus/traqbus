import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { App, localToday, pickTrip } from './App.tsx';
import { LangProvider } from './lang.tsx';

const ok = (body: unknown) => ({ ok: true, json: async () => body });
const prefs = { leadMinutes: 10, options: [5, 10, 15, 20, 30], default: 10, language: 'en' };

// Answers by URL, so adding a request elsewhere on the page does not shift every response.
function api(routes: Record<string, unknown>) {
  const calls: { url: string; init?: RequestInit }[] = [];
  const mock = vi.fn(async (url: string, init?: RequestInit) => {
    calls.push({ url, init });
    const key = Object.keys(routes).find(prefix => url.startsWith(prefix));
    if (!key) throw new Error('unexpected request ' + url);
    const value = routes[key];
    return typeof value === 'function' ? (value as (init?: RequestInit) => unknown)(init) : ok(value);
  });
  vi.stubGlobal('fetch', mock);
  return calls;
}

const students = { students: [{ studentId: 'student-a', rosterNumber: '042', name: 'Asha Verma', class: '6-A' }] };

describe('Parent viewer', () => {
  beforeEach(() => { vi.restoreAllMocks(); localStorage.clear(); });

  it('lists the child, finds today\'s trip, and shows the live freshness and stop ETA', async () => {
    api({
      '/v1/students': students,
      '/v1/alert-preferences': prefs,
      '/v1/trips?': { trips: [{ tripId: 'trip-1', status: 'active', studentIds: ['student-a'] }] },
      '/v1/trips/trip-1': { status: 'active', freshness: 'fresh', latest: { sequence: 3, latitude: 26, longitude: 75, capturedAt: 1000, receiveAgeMs: 5000 },
        stop: { id: 'p', name: 'Park Gate' }, eta: { etaSeconds: 480, basis: 'route' }, attendance: { state: 'boarded', at: Date.now() } },
    });
    render(<LangProvider><App /></LangProvider>);

    expect(await screen.findByRole('option', { name: 'Asha Verma (6-A)' })).toBeTruthy();
    // The trip loads by itself once the child is known.

    expect(await screen.findByText('Live')).toBeTruthy();
    expect(await screen.findByText('Trip in progress.')).toBeTruthy();
    expect(await screen.findByText(/Last updated 5s ago/)).toBeTruthy();
    expect(await screen.findByText('About 8 min to Park Gate')).toBeTruthy();
    expect(await screen.findByText(/^On the bus\. Boarded at/)).toBeTruthy();

    // Switch to Hindi: the same view reads in Hindi, and the choice is remembered.
    await userEvent.selectOptions(screen.getByLabelText('Language'), 'hi');
    expect(await screen.findByText('लाइव')).toBeTruthy();
    expect(screen.getByText('Park Gate तक करीब 8 मिनट')).toBeTruthy();
    expect(screen.getByText(/^बस में सवार हैं।/)).toBeTruthy();
    expect(localStorage.getItem('traqbus.lang')).toBe('hi');
    expect(document.documentElement.lang).toBe('hi');
    localStorage.removeItem('traqbus.lang');
  });

  it('shows a completed trip without a live "received ago" line', async () => {
    api({
      '/v1/students': students,
      '/v1/alert-preferences': prefs,
      '/v1/trips?': { trips: [{ tripId: 'trip-1', status: 'completed', studentIds: ['student-a'] }] },
      '/v1/trips/trip-1': { status: 'completed', freshness: 'completed', latest: { sequence: 9, latitude: 26, longitude: 75, capturedAt: 1000, receiveAgeMs: 5000 } },
    });
    render(<LangProvider><App /></LangProvider>);

    await screen.findByRole('option', { name: 'Asha Verma (6-A)' });
    await userEvent.click(screen.getByRole('button', { name: "View today's trip" }));

    expect(await screen.findByText('Trip completed')).toBeTruthy();
    expect(screen.queryByText(/received/)).toBeNull();
  });

  it('shows a cancelled trip instead of waiting for the bus, in English and Hindi', async () => {
    api({
      '/v1/students': students,
      '/v1/alert-preferences': prefs,
      '/v1/trips?': { trips: [{ tripId: 'trip-1', status: 'cancelled', studentIds: ['student-a'], delay: null }] },
      '/v1/trips/trip-1': { status: 'cancelled', freshness: 'unavailable', latest: null, stop: null, eta: null, attendance: null, delay: null },
    });
    render(<LangProvider><App /></LangProvider>);
    await screen.findByRole('option', { name: 'Asha Verma (6-A)' });
    await userEvent.click(screen.getByRole('button', { name: "View today's trip" }));

    expect(await screen.findByText('Trip cancelled')).toBeTruthy();
    expect(screen.getByText('The school has cancelled this trip. Please call the school office if you need help.')).toBeTruthy();
    expect(screen.queryByText('Waiting for the bus to start')).toBeNull();
    await userEvent.selectOptions(screen.getByLabelText('Language'), 'hi');
    expect(await screen.findByText('यात्रा रद्द')).toBeTruthy();
    localStorage.removeItem('traqbus.lang');
  });

  it('shows a running-late notice beside the live status', async () => {
    api({
      '/v1/students': students,
      '/v1/alert-preferences': prefs,
      '/v1/trips?': { trips: [{ tripId: 'trip-1', status: 'scheduled', studentIds: ['student-a'] }] },
      '/v1/trips/trip-1': { status: 'scheduled', freshness: 'unavailable', latest: null, stop: null, eta: null, attendance: null,
        delay: { minutes: 20, reportedAt: new Date().toISOString() } },
    });
    render(<LangProvider><App /></LangProvider>);
    await screen.findByRole('option', { name: 'Asha Verma (6-A)' });
    await userEvent.click(screen.getByRole('button', { name: "View today's trip" }));

    expect(await screen.findByText('Running about 20 min late')).toBeTruthy();
    expect(screen.getByText(/^Reported at .*The bus may make up time.$/)).toBeTruthy();
    expect(screen.getByText('Waiting for the bus to start')).toBeTruthy();
  });

  it('shows "no trip" when the child has none that day', async () => {
    api({ '/v1/students': students, '/v1/alert-preferences': prefs, '/v1/trips?': { trips: [] } });
    render(<LangProvider><App /></LangProvider>);

    await screen.findByRole('option', { name: 'Asha Verma (6-A)' });
    await userEvent.click(screen.getByRole('button', { name: "View today's trip" }));

    expect(await screen.findByText(/No trip for your child/)).toBeTruthy();
  });

  it('a stale position pauses the ETA instead of showing an old number', async () => {
    api({
      '/v1/students': students,
      '/v1/alert-preferences': prefs,
      '/v1/trips?': { trips: [{ tripId: 'trip-1', status: 'active', studentIds: ['student-a'] }] },
      '/v1/trips/trip-1': { status: 'active', freshness: 'stale', latest: null, stop: { id: 'p', name: 'Park Gate' }, eta: null },
    });
    render(<LangProvider><App /></LangProvider>);
    await screen.findByRole('option', { name: 'Asha Verma (6-A)' });
    await userEvent.click(screen.getByRole('button', { name: "View today's trip" }));
    expect(await screen.findByText("Your child's stop: Park Gate. ETA paused until the bus location updates.")).toBeTruthy();
  });

  it('a silent bus keeps the last position and estimate, marked with how old they are', async () => {
    api({
      '/v1/students': students,
      '/v1/alert-preferences': prefs,
      '/v1/trips?': { trips: [{ tripId: 'trip-1', status: 'active', studentIds: ['student-a'] }] },
      '/v1/trips/trip-1': { status: 'active', freshness: 'stale', stop: { id: 'p', name: 'Park Gate' }, eta: { etaSeconds: 420, basis: 'route' },
        latest: { sequence: 9, latitude: 26.9, longitude: 75.8, capturedAt: 1, receiveAgeMs: 7 * 60_000, source: 'phone' } },
    });
    render(<LangProvider><App /></LangProvider>);
    await screen.findByRole('option', { name: 'Asha Verma (6-A)' });
    await userEvent.click(screen.getByRole('button', { name: "View today's trip" }));
    expect(await screen.findByText('Last estimate: about 7 min to Park Gate. It may be out of date.')).toBeTruthy();
    expect(screen.getByText('Last updated 7 min ago')).toBeTruthy();
    expect(screen.getByText(/has not sent its location recently/)).toBeTruthy();
  });

  it('lets the parent choose how early the alert comes, and saves it', async () => {
    const calls = api({
      '/v1/students': students,
      '/v1/alert-preferences': (init?: RequestInit) => ok(init?.method === 'PUT' ? { ...prefs, leadMinutes: 20 } : prefs),
    });
    render(<LangProvider><App /></LangProvider>);
    const select = await screen.findByRole('combobox', { name: /Alert me/ });
    expect((select as HTMLSelectElement).value).toBe('10');
    await userEvent.selectOptions(select, '20');
    expect(await screen.findByText('Saved')).toBeTruthy();
    const put = calls.find(c => c.init?.method === 'PUT');
    expect(JSON.parse(String(put?.init?.body))).toEqual({ leadMinutes: 20 });
  });

  it('alert timing that fails to load says so and can be retried', async () => {
    let fail = true;
    api({
      '/v1/students': students,
      '/v1/alert-preferences': () => (fail ? { ok: false, status: 503, json: async () => ({}) } : ok(prefs)),
    });
    render(<LangProvider><App /></LangProvider>);
    expect(await screen.findByText(/Alert timing is unavailable/)).toBeTruthy();
    fail = false;
    await userEvent.click(screen.getByRole('button', { name: 'Retry' }));
    expect(await screen.findByRole('combobox', { name: /Alert me/ })).toBeTruthy();
  });

  it('surfaces an error when loading children fails', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: false, status: 401, json: async () => ({}) }));
    render(<LangProvider><App /></LangProvider>);
    expect(await screen.findByText('Please sign in again.')).toBeTruthy(); // never the raw server error
  });

  it('works when browser storage is blocked (language not remembered, no crash)', async () => {
    const blocked = () => { throw new DOMException('denied', 'SecurityError'); };
    const getItem = vi.spyOn(Storage.prototype, 'getItem').mockImplementation(blocked);
    const setItem = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(blocked);
    vi.stubGlobal('fetch', vi.fn(async (url: string) => ({ ok: true, json: async () => (url.includes('alert-preferences') ? { leadMinutes: 10, options: [5, 10], default: 10 } : { students: [] }) })));
    render(<LangProvider><App /></LangProvider>);
    await userEvent.selectOptions(await screen.findByLabelText('Language'), 'hi');
    expect(await screen.findByText('आपके बच्चे की बस')).toBeTruthy();
    getItem.mockRestore(); setItem.mockRestore();
  });

  it('asks once, in both languages, when the parent has never chosen; the answer is saved on the server', async () => {
    const calls = api({ '/v1/students': students, '/v1/alert-preferences': (init?: RequestInit) => ok(init?.method === 'PUT' ? { ...prefs, language: 'hi' } : { ...prefs, language: null }) });
    render(<LangProvider><App /></LangProvider>);
    expect(await screen.findByText('Which language do you prefer? You can change it any time.')).toBeTruthy();
    expect(screen.getByText('आप कौन-सी भाषा पसंद करेंगे? आप इसे कभी भी बदल सकते हैं।')).toBeTruthy();
    await userEvent.click(screen.getByRole('button', { name: 'हिन्दी' }));
    expect(await screen.findByText('आपके बच्चे की बस')).toBeTruthy();
    expect(screen.queryByText('Which language do you prefer? You can change it any time.')).toBeNull();
    const put = calls.find(c => c.init?.method === 'PUT');
    expect(JSON.parse(String(put?.init?.body))).toEqual({ language: 'hi' });
  });

  it('follows the language saved on the server, without asking', async () => {
    api({ '/v1/students': students, '/v1/alert-preferences': { ...prefs, language: 'hi' } });
    render(<LangProvider><App /></LangProvider>);
    expect(await screen.findByText('आपके बच्चे की बस')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'English' })).toBeNull();
  });

  it('sends a choice already made on this device instead of asking again', async () => {
    localStorage.setItem('traqbus.lang', 'hi');
    const calls = api({ '/v1/students': students, '/v1/alert-preferences': (init?: RequestInit) => ok(init?.method === 'PUT' ? { ...prefs, language: 'hi' } : { ...prefs, language: null }) });
    render(<LangProvider><App /></LangProvider>);
    await screen.findByText('आपके बच्चे की बस');
    await vi.waitFor(() => expect(calls.some(c => c.init?.method === 'PUT')).toBe(true));
    expect(JSON.parse(String(calls.find(c => c.init?.method === 'PUT')?.init?.body))).toEqual({ language: 'hi' });
    expect(screen.queryByText('Which language do you prefer? You can change it any time.')).toBeNull();
  });

  it('a switch that failed to save is sent again on the next load, not undone by the server', async () => {
    localStorage.setItem('traqbus.lang', 'hi');
    localStorage.setItem('traqbus.lang.unsynced', 'school-a/guardian-a1');
    const calls = api({ '/v1/students': students, '/v1/alert-preferences': (init?: RequestInit) => ok(init?.method === 'PUT' ? { ...prefs, language: 'hi' } : { ...prefs, language: 'en' }) });
    render(<LangProvider><App /></LangProvider>);
    await vi.waitFor(() => expect(calls.some(c => c.init?.method === 'PUT')).toBe(true));
    expect(JSON.parse(String(calls.find(c => c.init?.method === 'PUT')?.init?.body))).toEqual({ language: 'hi' });
    expect(screen.getByText('आपके बच्चे की बस')).toBeTruthy();
    await vi.waitFor(() => expect(localStorage.getItem('traqbus.lang.unsynced')).toBeNull());
  });

  it('adds a second child with an invite code and lists it', async () => {
    let claimed = false;
    const calls = api({
      '/v1/students': () => ok(claimed ? { students: [...students.students, { studentId: 'student-b', rosterNumber: '043' }] } : students),
      '/v1/alert-preferences': prefs,
      '/v1/invitations/claim': () => { claimed = true; return ok({ schoolId: 'school-a', role: 'guardian', studentId: 'student-b' }); },
    });
    render(<LangProvider><App /></LangProvider>);
    await screen.findByRole('option', { name: 'Asha Verma (6-A)' });
    await userEvent.click(screen.getByText('Add another child with an invite code'));
    await userEvent.type(screen.getByLabelText('Invite code'), 'AB12-CD34-EF56');
    await userEvent.click(screen.getByRole('button', { name: 'Continue' }));
    expect(await screen.findByText('Done. Your child has been added.')).toBeTruthy();
    expect(await within(screen.getByRole('combobox', { name: 'Child' })).findByRole('option', { name: 'Roll no. 043' })).toBeTruthy();
    const claim = calls.find(c => c.url.endsWith('/v1/invitations/claim'));
    expect(JSON.parse(String(claim?.init?.body))).toEqual({ code: 'AB12-CD34-EF56' });
  });
});

describe('school sections', () => {
  beforeEach(() => { vi.restoreAllMocks(); localStorage.clear(); });
  it('shows messages, the route with the child\'s stop, and sends a complaint once', async () => {
    let complaints: unknown[] = [], fail = true;
    const calls = api({
      '/v1/students': students, '/v1/alert-preferences': prefs, '/v1/trips?': { trips: [] },
      '/v1/announcements': { announcements: [{ id: 'm1', kind: 'emergency', body: 'School closes at noon', createdAt: '2026-12-20T04:00:00Z' }] },
      '/v1/transport': { school: { name: 'DPS', phone: '01244001234', emergencyPhone: null }, routes: [{ routeId: 'r', name: 'Park Gate', stopId: 'p1', registration: 'HR26A1',
        stops: [{ id: 'p1', name: 'Park Gate stop', time: '07:20', lat: 1, lng: 1 }, { id: 'p2', name: 'School', time: null, lat: 1, lng: 1 }] }] },
      '/v1/complaints': (init?: RequestInit) => {
        if (init?.method !== 'POST') return ok({ complaints });
        if (fail) { fail = false; throw new TypeError('offline'); }
        const sent = JSON.parse(String(init.body));
        complaints = [{ ...sent, status: 'open', response: null, createdAt: '2026-12-20T05:00:00Z', files: [] }];
        return ok({ complaint: complaints[0] });
      },
    });
    render(<LangProvider><App /></LangProvider>);
    expect(await screen.findByText('School closes at noon')).toBeTruthy();
    expect((await screen.findByText(/Park Gate stop, 07:20/)).getAttribute('aria-current')).toBe('true');
    expect(screen.getByRole('link', { name: 'Transport office: 01244001234' }).getAttribute('href')).toBe('tel:01244001234');
    await userEvent.type(screen.getByLabelText('What happened?'), 'Bus left early');
    await userEvent.click(screen.getByRole('button', { name: 'Send to the school' }));
    expect(await screen.findByText('No connection. Check your internet and try again.')).toBeTruthy();
    await userEvent.click(screen.getByRole('button', { name: 'Send to the school' }));
    expect(await screen.findByText('Sent. The school will reply here.')).toBeTruthy();
    expect(await screen.findByText('Bus left early')).toBeTruthy();
    const posts = calls.filter(c => c.url.endsWith('/v1/complaints') && c.init?.method === 'POST').map(c => JSON.parse(String(c.init?.body)));
    expect(posts.length).toBe(2);
    expect(posts[0].id).toBe(posts[1].id); // a retry is the same complaint
    expect(posts[1]).toMatchObject({ category: 'late', body: 'Bus left early', studentId: 'student-a' });
  });
});

describe('child switch', () => {
  beforeEach(() => { vi.restoreAllMocks(); localStorage.clear(); });
  it('a slow answer for the previous child never replaces the chosen child\'s trip', async () => {
    let releaseA: () => void = () => {};
    const slowA = new Promise<void>(r => { releaseA = r; });
    api({
      '/v1/students': { students: [{ studentId: 'kid-a', rosterNumber: '1' }, { studentId: 'kid-b', rosterNumber: '2' }] },
      '/v1/alert-preferences': prefs,
      '/v1/trips?': { trips: [{ tripId: 'ta', status: 'completed', studentIds: ['kid-a'] }, { tripId: 'tb', status: 'scheduled', studentIds: ['kid-b'] }] },
      '/v1/trips/ta': async () => { await slowA; return ok({ status: 'completed', freshness: 'completed', latest: null }); },
      '/v1/trips/tb': { status: 'scheduled', freshness: 'unavailable', latest: null },
    });
    render(<LangProvider><App /></LangProvider>);
    const picker = await screen.findByRole('combobox', { name: /child/i });
    await within(picker).findByRole('option', { name: 'Roll no. 2' });
    await userEvent.selectOptions(picker, 'kid-b');
    expect(await screen.findByText('Trip not started yet.')).toBeTruthy();
    releaseA();
    await new Promise(r => setTimeout(r, 20));
    expect(screen.queryByText(/Trip completed|Trip ended/)).toBeNull();
    expect(screen.getByText('Trip not started yet.')).toBeTruthy();
  });
});

describe('trip choice', () => {
  const row = (tripId: string, status: string, studentIds = ['k']) => ({ tripId, status, studentIds });
  it('prefers the running trip, then the next, then the last finished one', () => {
    expect(pickTrip([row('am', 'completed'), row('pm', 'active')], 'k')?.tripId).toBe('pm');
    expect(pickTrip([row('am', 'completed'), row('pm', 'scheduled')], 'k')?.tripId).toBe('pm');
    expect(pickTrip([row('am', 'completed'), row('pm', 'completed')], 'k')?.tripId).toBe('pm');
    expect(pickTrip([row('am', 'active', ['other'])], 'k')).toBeUndefined();
  });
  it('uses the local date, not UTC', () => {
    expect(localToday(new Date(2026, 11, 15, 0, 30))).toBe('2026-12-15');
  });
});
