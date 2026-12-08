import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { App } from './App.tsx';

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
const base = { '/v1/students': { students: [{ studentId: 'kid', rosterNumber: '7' }] }, '/v1/routes': { routes: [] } };

describe('Admin app', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    let n = 0;
    vi.stubGlobal('crypto', { randomUUID: () => `id-${++n}` });
  });

  it('publishes a dated trip, shows confirmation, and lists it on the board', async () => {
    api({
      ...base,
      'POST /v1/trips': () => ({ status: 201, body: { tripId: 'trip-123', status: 'scheduled' } }),
      '/v1/trips?': { trips: [{ tripId: 'trip-1234abcd', status: 'scheduled', studentIds: ['student-a'] }] },
    });
    render(<App />);
    await userEvent.click(screen.getByRole('button', { name: 'Publish' }));
    expect(await screen.findByText(/Published trip trip-123/)).toBeTruthy();
    expect(await screen.findByText('Scheduled')).toBeTruthy();
    expect(await screen.findByText('student-a')).toBeTruthy();
  });

  it('publishes with the chosen route', async () => {
    const calls = api({ ...base, '/v1/routes': { routes: [morning] }, 'POST /v1/trips': () => ({ status: 201, body: { tripId: 't' } }), '/v1/trips?': { trips: [] } });
    render(<App />);
    await userEvent.selectOptions(await screen.findByRole('combobox', { name: 'Route' }), await screen.findByRole('option', { name: 'Morning A' }));
    await userEvent.click(screen.getByRole('button', { name: 'Publish' }));
    await screen.findByText(/Published trip/);
    expect(calls.find(c => c.method === 'POST')?.body).toMatchObject({ routeId: 'r1' });
  });

  it('shows an error when the board load fails', async () => {
    api({ ...base, '/v1/trips?': () => ({ status: 401, body: {} }) });
    render(<App />);
    await userEvent.click(screen.getByRole('button', { name: 'Refresh' }));
    expect(await screen.findByText(/401/)).toBeTruthy();
  });

  it('creates a route from typed stops, pasted as "lat, lng", and rejects a bad location', async () => {
    const calls = api({ ...base, 'PUT /v1/routes/': (init?: RequestInit) => ({ body: { route: { ...JSON.parse(String(init?.body)), id: 'id-1', version: 1 } } }) });
    render(<App />);
    await userEvent.click(await screen.findByRole('button', { name: 'New route' }));
    const editor = screen.getByRole('form', { name: 'Route editor' });
    await userEvent.type(within(editor).getByLabelText('Route name'), 'Morning B');
    await userEvent.click(within(editor).getByRole('button', { name: 'Add stop' }));
    await userEvent.type(within(editor).getByLabelText('Stop name'), 'Park Gate');
    await userEvent.type(within(editor).getByLabelText('Location'), 'near the park');
    await userEvent.click(within(editor).getByRole('button', { name: 'Save route' }));
    expect(await screen.findByText(/needs a location like/)).toBeTruthy();
    expect(calls.some(c => c.method === 'PUT')).toBe(false);

    await userEvent.clear(within(editor).getByLabelText('Location'));
    await userEvent.type(within(editor).getByLabelText('Location'), '28.6139, 77.2090');
    await userEvent.click(within(editor).getByRole('button', { name: 'Save route' }));
    expect(await screen.findByText('Saved Morning B.')).toBeTruthy();
    const put = calls.find(c => c.method === 'PUT');
    expect(put?.url).toBe('/v1/routes/id-1');
    expect(put?.body).toEqual({ name: 'Morning B', stops: [{ id: 'id-2', name: 'Park Gate', lat: 28.6139, lng: 77.209 }] });
  });

  it('sends the loaded version and offers a reload on a concurrent edit', async () => {
    const calls = api({ ...base, '/v1/routes': { routes: [morning] }, '/v1/routes/r1/assignments': { assignments: [] },
      'PUT /v1/routes/r1': () => ({ status: 409, body: { error: 'Route changed since it was loaded; reload and try again' } }) });
    render(<App />);
    await userEvent.click(await screen.findByRole('button', { name: 'Edit Morning A' }));
    await userEvent.click(screen.getByRole('button', { name: 'Save route' }));
    expect(await screen.findByText(/Route changed since it was loaded/)).toBeTruthy();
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
    await userEvent.click(await screen.findByRole('button', { name: 'Edit Morning A' }));
    await userEvent.click(screen.getByRole('button', { name: 'Remove Park Gate' }));
    await userEvent.click(screen.getByRole('button', { name: 'Save route' }));
    const target = await screen.findByRole('combobox', { name: /kid move to/ });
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
    await userEvent.click(await screen.findByRole('button', { name: 'Copy Morning A as the return route' }));
    expect(await screen.findByText('Saved Morning A (return).')).toBeTruthy();
    const puts = calls.filter(c => c.method === 'PUT');
    expect(puts[0].body).toMatchObject({ name: 'Morning A (return)', stops: [{ id: 's' }, { id: 'p' }] });
    expect(puts[0].body).not.toHaveProperty('version');
    expect(puts[1]).toMatchObject({ url: '/v1/routes/id-1/assignments', body: { assignments: [{ studentId: 'kid', stopId: 'p' }] } });
  });

  it('assigns a student to a stop', async () => {
    const calls = api({ ...base, '/v1/routes': { routes: [morning] }, '/v1/routes/r1/assignments': { assignments: [] },
      'PUT /v1/routes/r1/assignments/kid': { studentId: 'kid', stopId: 's' } });
    render(<App />);
    await userEvent.click(await screen.findByRole('button', { name: 'Edit Morning A' }));
    await userEvent.selectOptions(await screen.findByRole('combobox', { name: 'Stop for kid' }), 's');
    expect(calls.find(c => c.method === 'PUT')).toMatchObject({ url: '/v1/routes/r1/assignments/kid', body: { stopId: 's' } });
  });
});
