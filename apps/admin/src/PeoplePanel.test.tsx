import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { PeoplePanel } from './PeoplePanel.tsx';
import { LangProvider } from './lang.tsx';
import type { Member } from './api.ts';

const res = (status: number, body: unknown) => ({ ok: status < 400, status, json: async () => body });
const identity = { school: 's1', user: '', role: 'dispatcher' as const };
const person = (extra: Partial<Member>): Member => ({
  userId: 'u', role: 'guardian', name: null, you: false, rosterNumbers: [], phones: [], openTrips: [], status: 'active',
  removedAt: null, removedBy: null, removeReason: null, restoredAt: null, restoredBy: null, restorable: false, ...extra,
});
const people = [
  person({ userId: 'disp', role: 'dispatcher', name: 'Office', you: true }),
  person({ userId: 'disp_b', role: 'dispatcher', name: 'Office B' }),
  person({ userId: 'crew1', role: 'crew', name: 'Ramesh', openTrips: [{ tripId: 't1', serviceDate: '2026-12-15', status: 'active' }, { tripId: 't2', serviceDate: '2026-12-16', status: 'scheduled' }] }),
  person({ userId: 'crew2', role: 'crew', name: 'Anil' }),
  person({ userId: 'mum', rosterNumbers: ['A-1', 'A-2'], phones: ['+919876543210'] }),
  person({ userId: 'old', role: 'crew', name: 'Suresh', status: 'removed', removedAt: '2026-12-15T05:00:00Z', removedBy: 'disp', removeReason: 'Left', restorable: true }),
  person({ userId: 'older', role: 'crew', name: 'Mahesh', status: 'removed', removedAt: '2026-11-01T05:00:00Z', removedBy: 'disp', removeReason: 'Left' }),
];

function stub(answer: { status: number; body: unknown }) {
  const calls: { url: string; method: string; body: unknown }[] = [];
  vi.stubGlobal('fetch', vi.fn(async (url: string, init?: RequestInit) => {
    if (url === '/v1/members') return res(200, { members: people });
    calls.push({ url, method: init?.method ?? 'GET', body: init?.body ? JSON.parse(String(init.body)) : undefined });
    return res(answer.status, answer.body);
  }));
  return calls;
}
const shown = () => render(<LangProvider><PeoplePanel identity={identity} /></LangProvider>);
async function toConfirm(button: string, reason: string) {
  await userEvent.click(await screen.findByRole('button', { name: button }));
  expect((screen.getByRole('button', { name: 'Next' }) as HTMLButtonElement).disabled).toBe(true);
  await userEvent.type(screen.getByLabelText(/Reason/), reason);
  await userEvent.click(screen.getByRole('button', { name: 'Next' }));
  return screen.getByRole('alertdialog');
}

describe('PeoplePanel', () => {
  beforeEach(() => { localStorage.clear(); vi.unstubAllGlobals(); });

  it('offers removal for parents and crew only, never yourself or staff, and undo only when recent', async () => {
    stub({ status: 200, body: {} });
    shown();
    expect(await screen.findByText('Office (you)')).toBeTruthy();
    expect(screen.getByText('A-1, A-2')).toBeTruthy();
    expect(screen.getAllByText(/Removed .*: Left/, { selector: 'span' })).toHaveLength(2);
    const remove = screen.getAllByRole('button', { name: /^Remove access for/ }).map(b => b.getAttribute('aria-label'));
    expect(remove).toEqual(['Remove access for Ramesh', 'Remove access for Anil', 'Remove access for +919876543210']);
    const undo = screen.getAllByRole('button', { name: /^Undo removal for/ }).map(b => b.getAttribute('aria-label'));
    expect(undo).toEqual(['Undo removal for Suresh']);
  });

  it('shows a parent\'s phones and children before removing, and removes after the confirm step', async () => {
    const calls = stub({ status: 200, body: { member: {}, removed: true, cancelledInvitations: 1 } });
    shown();
    const dialog = await toConfirm('Remove access for +919876543210', 'Phone lost');
    expect(calls).toHaveLength(0);
    expect(dialog.textContent).toContain('Remove access for +919876543210 (Parent)?');
    expect(dialog.textContent).toContain('Phones: +919876543210');
    expect(dialog.textContent).toContain('Children (roll numbers): A-1, A-2');
    expect(dialog.textContent).toContain('a lost phone that is still signed in can work again');
    // Back keeps the reason.
    await userEvent.click(screen.getByRole('button', { name: 'Back' }));
    expect((screen.getByLabelText(/Reason/) as HTMLInputElement).value).toBe('Phone lost');
    await userEvent.click(screen.getByRole('button', { name: 'Next' }));
    await userEvent.click(screen.getByRole('button', { name: 'Yes, remove access' }));
    expect(calls).toEqual([{ url: '/v1/members/mum/guardian/remove', method: 'POST', body: { reason: 'Phone lost' } }]);
    const status = (await screen.findByRole('status')).textContent;
    expect(status).toContain('Access removed for +919876543210.');
    expect(status).toContain('1 waiting invites cancelled.');
  });

  it('lists a crew member\'s open trips and asks again when one is running', async () => {
    const calls = stub({ status: 200, body: { member: {}, removed: true, cancelledInvitations: 0 } });
    shown();
    const dialog = await toConfirm('Remove access for Ramesh', 'Left the job');
    expect(dialog.textContent).toContain('Trips still assigned to them: 2.');
    expect(dialog.textContent).toContain('running now');
    expect(dialog.textContent).toContain('planned');
    const yes = screen.getByRole('button', { name: 'Yes, remove access' }) as HTMLButtonElement;
    expect(yes.disabled).toBe(true);
    await userEvent.click(screen.getByLabelText(/Understood: the running trip/));
    expect(yes.disabled).toBe(false);
    await userEvent.click(yes);
    expect(calls).toEqual([{ url: '/v1/members/crew1/crew/remove', method: 'POST', body: { reason: 'Left the job' } }]);
  });

  it('confirms at once for crew with no open trips', async () => {
    stub({ status: 200, body: {} });
    shown();
    const dialog = await toConfirm('Remove access for Anil', 'Left');
    expect(dialog.textContent).toContain('No trips running or planned for them.');
    expect((screen.getByRole('button', { name: 'Yes, remove access' }) as HTMLButtonElement).disabled).toBe(false);
  });

  it('shows the server reason when removal is refused, and keeps the confirm step open', async () => {
    stub({ status: 404, body: { error: 'Not found' } });
    shown();
    await toConfirm('Remove access for +919876543210', 'Phone lost');
    await userEvent.click(screen.getByRole('button', { name: 'Yes, remove access' }));
    expect((await screen.findByRole('alert')).textContent).toContain('Not found');
    expect(screen.getByRole('alertdialog')).toBeTruthy();
  });

  it('undoes a recent removal after a confirm that warns against it for a lost phone', async () => {
    const calls = stub({ status: 200, body: { member: {}, restored: true } });
    const ask = vi.spyOn(window, 'confirm').mockReturnValueOnce(false).mockReturnValueOnce(true);
    shown();
    await userEvent.click(await screen.findByRole('button', { name: 'Undo removal for Suresh' }));
    expect(ask.mock.calls[0][0]).toContain('Do not undo for a lost phone');
    expect(calls).toHaveLength(0);
    await userEvent.click(screen.getByRole('button', { name: 'Undo removal for Suresh' }));
    expect(calls).toEqual([{ url: '/v1/members/old/crew/restore', method: 'POST', body: undefined }]);
    expect((await screen.findByRole('status')).textContent).toContain('Access is back for Suresh.');
  });
});
