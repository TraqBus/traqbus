import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { PeoplePanel } from './PeoplePanel.tsx';
import { LangProvider } from './lang.tsx';
import type { Member } from './api.ts';

const res = (status: number, body: unknown) => ({ ok: status < 400, status, json: async () => body });
const identity = { school: 's1', user: 'disp', role: 'dispatcher' as const };
const person = (extra: Partial<Member>): Member => ({
  userId: 'u', role: 'guardian', name: null, you: false, rosterNumbers: [], phones: [], status: 'active', removedAt: null, removedBy: null, removeReason: null, ...extra,
});
const people = [
  person({ userId: 'disp', role: 'dispatcher', name: 'Office', you: true }),
  person({ userId: 'crew1', role: 'crew', name: 'Ramesh' }),
  person({ userId: 'mum', rosterNumbers: ['A-1', 'A-2'], phones: ['+919876543210'] }),
  person({ userId: 'old', role: 'crew', name: 'Suresh', status: 'removed', removedAt: '2026-12-01T05:00:00Z', removedBy: 'disp', removeReason: 'Left' }),
];

function stub(removal: { status: number; body: unknown }) {
  const calls: { url: string; method: string; body: unknown }[] = [];
  let list = people;
  vi.stubGlobal('fetch', vi.fn(async (url: string, init?: RequestInit) => {
    if (url === '/v1/members') return res(200, { members: list });
    calls.push({ url, method: init?.method ?? 'GET', body: init?.body ? JSON.parse(String(init.body)) : undefined });
    if (removal.status === 200) list = list.map(m => (m.userId === 'crew1' ? { ...m, status: 'removed' as const, removedAt: '2026-12-15T05:00:00Z', removeReason: 'Left the job' } : m));
    return res(removal.status, removal.body);
  }));
  return calls;
}
const shown = () => render(<LangProvider><PeoplePanel identity={identity} /></LangProvider>);

describe('PeoplePanel', () => {
  beforeEach(() => { localStorage.clear(); vi.unstubAllGlobals(); });

  it('lists people, and offers no removal for yourself or someone already removed', async () => {
    stub({ status: 200, body: {} });
    shown();
    expect(await screen.findByText('Office (you)')).toBeTruthy();
    expect(screen.getByText('A-1, A-2')).toBeTruthy();
    expect(screen.getByText('+919876543210')).toBeTruthy();
    expect(screen.getByText(/Removed .*: Left/)).toBeTruthy();
    const buttons = screen.getAllByRole('button', { name: /^Remove access for/ }).map(b => b.getAttribute('aria-label'));
    expect(buttons).toEqual(['Remove access for Ramesh', 'Remove access for +919876543210']);
  });

  it('removes only after a reason and a confirm step, then reports the clean-ups', async () => {
    const calls = stub({ status: 200, body: { member: {}, removed: true, cancelledInvitations: 1, openTrips: [{ tripId: 't', serviceDate: '2026-12-15', status: 'scheduled' }] } });
    shown();
    await userEvent.click(await screen.findByRole('button', { name: 'Remove access for Ramesh' }));
    expect((screen.getByRole('button', { name: 'Next' }) as HTMLButtonElement).disabled).toBe(true);
    await userEvent.type(screen.getByLabelText(/Reason/), 'Left the job');
    await userEvent.click(screen.getByRole('button', { name: 'Next' }));
    expect(calls).toHaveLength(0);
    expect(screen.getByRole('alertdialog').textContent).toContain('Remove access for Ramesh (Crew)?');
    // Back keeps the reason.
    await userEvent.click(screen.getByRole('button', { name: 'Back' }));
    expect((screen.getByLabelText(/Reason/) as HTMLInputElement).value).toBe('Left the job');
    await userEvent.click(screen.getByRole('button', { name: 'Next' }));
    await userEvent.click(screen.getByRole('button', { name: 'Yes, remove access' }));
    expect(calls).toEqual([{ url: '/v1/members/crew1/crew/remove', method: 'POST', body: { reason: 'Left the job' } }]);
    const status = (await screen.findByRole('status')).textContent;
    expect(status).toContain('Access removed for Ramesh.');
    expect(status).toContain('1 waiting invites cancelled.');
    expect(status).toContain('still on 1 trips');
    expect(screen.queryByRole('button', { name: 'Remove access for Ramesh' })).toBeNull();
  });

  it('shows the server reason when removal is refused, and keeps the confirm step open', async () => {
    stub({ status: 404, body: { error: 'Not found' } });
    shown();
    await userEvent.click(await screen.findByRole('button', { name: 'Remove access for +919876543210' }));
    await userEvent.type(screen.getByLabelText(/Reason/), 'Phone lost');
    await userEvent.click(screen.getByRole('button', { name: 'Next' }));
    await userEvent.click(screen.getByRole('button', { name: 'Yes, remove access' }));
    expect((await screen.findByRole('alert')).textContent).toContain('Not found');
    expect(screen.getByRole('alertdialog')).toBeTruthy();
  });

  it('warns that only support can restore school office staff', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => res(200, { members: [person({ userId: 'disp_b', role: 'dispatcher', name: 'Office B' })] })));
    shown();
    await userEvent.click(await screen.findByRole('button', { name: 'Remove access for Office B' }));
    await userEvent.type(screen.getByLabelText(/Reason/), 'Moved');
    await userEvent.click(screen.getByRole('button', { name: 'Next' }));
    expect(screen.getByRole('alertdialog').textContent).toContain('Only Traqbus support can give school office access back.');
  });
});
