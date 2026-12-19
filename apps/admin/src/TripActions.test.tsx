import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { schoolToday } from '../../../packages/api-client/src/service-date.ts';
import { TripActions } from './TripActions.tsx';
import { LangProvider } from './lang.tsx';
import type { TripRow, Vehicle } from './api.ts';

const res = (status: number, body: unknown) => ({ ok: status < 400, status, json: async () => body });
const identity = { school: 's1', user: 'disp', role: 'dispatcher' as const };
const vehicles: Vehicle[] = [{ id: 'bus1', registration: 'RJ14PB0001', devices: [] }, { id: 'bus2', registration: 'RJ14PB0002', devices: [] }];
const row = (extra: Partial<TripRow> = {}): TripRow => ({ tripId: 't1', status: 'scheduled', studentIds: [], delay: null, crewId: 'crew', vehicleId: 'bus1', locationSource: 'phone', ...extra });

function stub(status = 200, body: unknown = {}) {
  const calls: { url: string; method: string; body: unknown }[] = [];
  vi.stubGlobal('fetch', vi.fn(async (url: string, init?: RequestInit) => {
    if (url === '/v1/vehicles') return res(200, { vehicles: [...vehicles, { id: 'busy', registration: 'RJ-BUSY', activeTripId: 't2', devices: [] }] });
    calls.push({ url, method: init?.method ?? 'GET', body: init?.body ? JSON.parse(String(init.body)) : undefined });
    return res(status, body);
  }));
  return calls;
}
const show = (trip: TripRow, onChanged = vi.fn(), serviceDate = schoolToday()) => {
  render(<LangProvider><TripActions identity={identity} trip={trip} crew={[{ userId: 'crew2', name: 'Anita' }]} serviceDate={serviceDate} onChanged={onChanged} /></LangProvider>);
  return onChanged;
};

describe('TripActions', () => {
  beforeEach(() => { localStorage.clear(); vi.unstubAllGlobals(); });

  it('cancels only after a reason and a confirm step', async () => {
    const calls = stub(200, { tripId: 't1', status: 'cancelled', reason: 'Rain', cancelledAt: 'x' });
    const onChanged = show(row());
    await userEvent.click(screen.getByRole('button', { name: 'Cancel trip' }));
    expect((screen.getByRole('button', { name: 'Next' }) as HTMLButtonElement).disabled).toBe(true);
    await userEvent.type(screen.getByLabelText(/Reason \(kept/), 'Rain');
    await userEvent.click(screen.getByRole('button', { name: 'Next' }));
    expect(calls).toHaveLength(0);
    expect((screen.getByRole('alertdialog')).textContent).toContain('Parents of every child on it will be told');
    await userEvent.click(screen.getByRole('button', { name: 'Yes, cancel the trip' }));
    expect(calls).toEqual([{ url: '/v1/trips/t1/cancel', method: 'POST', body: { reason: 'Rain' } }]);
    expect((await screen.findByRole('status')).textContent).toContain('Trip cancelled. Parents will be told.');
    expect(onChanged).toHaveBeenCalled();
  });

  it('a board refresh closes a form that no longer fits the trip, says so, and keeps one that does', async () => {
    const calls = stub(200, { tripId: 't1', status: 'scheduled', changed: true });
    const ui = (trip: TripRow) => <LangProvider><TripActions identity={identity} trip={trip} crew={[{ userId: 'crew2', name: 'Anita' }]} serviceDate={schoolToday()} onChanged={vi.fn()} /></LangProvider>;
    const { rerender } = render(ui(row()));
    await userEvent.click(screen.getByRole('button', { name: 'Change bus or crew' }));
    rerender(ui(row({ vehicleId: 'bus2' }))); // a colleague moved it to bus2
    expect(screen.queryByRole('button', { name: 'Save change' })).toBeNull();
    expect(screen.getByRole('status').textContent).toContain('this form was closed');

    await userEvent.click(screen.getByRole('button', { name: 'Change bus or crew' }));
    await userEvent.selectOptions(screen.getByLabelText('Crew'), 'crew2');
    rerender(ui(row({ vehicleId: 'bus2', status: 'active' }))); // the crew started it
    expect(screen.queryByRole('button', { name: 'Save change' })).toBeNull();
    expect(calls).toHaveLength(0);

    rerender(ui(row({ vehicleId: 'bus2' })));
    await userEvent.click(await screen.findByRole('button', { name: 'Report delay' }));
    rerender(ui(row({ status: 'active' }))); // the crew started: a delay still applies
    expect(screen.getByRole('button', { name: 'Send delay' })).toBeTruthy();
    rerender(ui(row({ status: 'completed' })));
    expect(screen.queryByRole('button', { name: 'Send delay' })).toBeNull();
    expect(screen.getByRole('status').textContent).toContain('this form was closed');
  });

  it('sends the reason parents see when one is picked', async () => {
    const calls = stub(200, { tripId: 't1', status: 'cancelled', reason: 'Rain', reasonCode: 'weather', cancelledAt: 'x' });
    show(row());
    await userEvent.click(screen.getByRole('button', { name: 'Cancel trip' }));
    await userEvent.type(screen.getByLabelText(/Reason \(kept/), 'Rain');
    await userEvent.selectOptions(screen.getByLabelText('Reason parents see'), 'weather');
    await userEvent.click(screen.getByRole('button', { name: 'Next' }));
    await userEvent.click(screen.getByRole('button', { name: 'Yes, cancel the trip' }));
    expect(calls).toEqual([{ url: '/v1/trips/t1/cancel', method: 'POST', body: { reason: 'Rain', reasonCode: 'weather' } }]);
  });

  it('ends a running trip after a reason and a confirm step', async () => {
    const calls = stub(200, { tripId: 't1', status: 'completed', reason: 'Phone died', endedAt: 'x', finalSequence: 3 });
    show(row({ status: 'active', signalLost: true }));
    await userEvent.click(screen.getByRole('button', { name: 'End trip' }));
    await userEvent.type(screen.getByLabelText(/Why the office/), 'Phone died');
    await userEvent.click(screen.getByRole('button', { name: 'Next' }));
    expect(calls).toHaveLength(0);
    await userEvent.click(screen.getByRole('button', { name: 'Yes, end the trip' }));
    expect(calls).toEqual([{ url: '/v1/trips/t1/office-end', method: 'POST', body: { reason: 'Phone died' } }]);
    expect((await screen.findByRole('status')).textContent).toContain('Trip ended.');
  });

  it('reports a delay with the minutes picker', async () => {
    const calls = stub(200, { tripId: 't1', status: 'active', delay: { minutes: 30, note: null, reportedAt: 'x' } });
    show(row({ status: 'active' }));
    expect(screen.queryByRole('button', { name: 'Cancel trip' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Change bus or crew' })).toBeNull();
    await userEvent.click(screen.getByRole('button', { name: 'Report delay' }));
    await userEvent.selectOptions(screen.getByLabelText('Minutes late'), '30');
    await userEvent.click(screen.getByRole('button', { name: 'Send delay' }));
    expect(calls).toEqual([{ url: '/v1/trips/t1/delay', method: 'POST', body: { minutes: 30 } }]);
    expect((await screen.findByRole('status')).textContent).toContain('Delay sent.');
  });

  it('changes the bus and shows the server reason on a refusal', async () => {
    const calls = stub(422, { error: 'Vehicle has no active GPS unit' });
    show(row());
    await userEvent.click(screen.getByRole('button', { name: 'Change bus or crew' }));
    await userEvent.selectOptions(screen.getByLabelText('Bus'), 'bus2');
    await userEvent.click(screen.getByRole('button', { name: 'Save change' }));
    expect(calls[0]).toEqual({ url: '/v1/trips/t1/reassign', method: 'POST', body: { vehicleId: 'bus2' } });
    expect((await screen.findByRole('alert')).textContent).toContain('Vehicle has no active GPS unit');
  });

  it('limits a running phone trip to replacing its bus with an available bus', async () => {
    const calls = stub(200, { changed: true });
    show(row({ status: 'active' }));
    await userEvent.click(screen.getByRole('button', { name: 'Change bus' }));
    expect(screen.queryByLabelText('Crew')).toBeNull();
    expect(screen.queryByRole('option', { name: 'RJ-BUSY' })).toBeNull();
    expect(screen.queryByRole('option', { name: 'No bus' })).toBeNull();
    await userEvent.selectOptions(screen.getByLabelText('Bus'), 'bus2');
    await userEvent.click(screen.getByRole('button', { name: 'Save change' }));
    expect(calls[0].body).toEqual({ vehicleId: 'bus2' });
  });

  it('selects crew by name and hides delay reporting on other dates', async () => {
    const calls = stub(200, { changed: true });
    show(row(), vi.fn(), '2020-01-01');
    expect(screen.queryByRole('button', { name: 'Report delay' })).toBeNull();
    await userEvent.click(screen.getByRole('button', { name: 'Change bus or crew' }));
    await userEvent.selectOptions(screen.getByLabelText('Crew'), screen.getByRole('option', { name: 'Anita' }));
    await userEvent.click(screen.getByRole('button', { name: 'Save change' }));
    expect(calls[0].body).toEqual({ crewId: 'crew2' });
  });

  it('clears the current delay', async () => {
    const calls = stub(200, { delay: null });
    show(row({ delay: { minutes: 5, reportedAt: 'x' } }));
    await userEvent.click(screen.getByRole('button', { name: 'Back on time' }));
    expect(calls[0].body).toEqual({ minutes: 0 });
    expect((await screen.findByRole('status')).textContent).toBe('Delay cleared.');
  });

  it('sends nothing when nothing changed', async () => {
    const calls = stub();
    show(row());
    await userEvent.click(screen.getByRole('button', { name: 'Change bus or crew' }));
    await userEvent.click(screen.getByRole('button', { name: 'Save change' }));
    expect(calls).toHaveLength(0);
    expect((screen.getByRole('status')).textContent).toContain('Nothing changed.');
  });

  it('shows cancelled and late badges, and no actions on a cancelled trip', () => {
    stub();
    show(row({ status: 'cancelled', cancelReason: 'Rain' }));
    expect(screen.getByText('Cancelled').getAttribute('title')).toBe('Rain');
    expect(screen.queryByRole('button')).toBeNull();
  });

  it('shows the late badge in Hindi', () => {
    stub();
    localStorage.setItem('traqbus.admin.lang', 'hi');
    show(row({ delay: { minutes: 20, reportedAt: '2026-12-15T02:30:00Z', note: null } }));
    expect(screen.getByText('करीब 20 मिनट देर')).toBeTruthy();
  });
});
