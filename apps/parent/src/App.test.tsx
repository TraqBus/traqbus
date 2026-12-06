import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { App } from './App.tsx';

const children = { ok: true, json: async () => ({ students: [{ studentId: 'student-a', rosterNumber: '042' }] }) };

describe('Parent viewer', () => {
  beforeEach(() => vi.restoreAllMocks());

  it('lists the child, finds today\'s trip, and shows the live freshness', async () => {
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(children)
      .mockResolvedValueOnce({ ok: true, json: async () => ({ trips: [{ tripId: 'trip-1', status: 'active', studentIds: ['student-a'] }] }) })
      .mockResolvedValueOnce({ ok: true, json: async () => ({ status: 'active', freshness: 'fresh', latest: { sequence: 3, latitude: 26, longitude: 75, capturedAt: 1000, receiveAgeMs: 5000 } }) });
    vi.stubGlobal('fetch', fetchMock);
    render(<App />);

    expect(await screen.findByRole('option', { name: /student-a/ })).toBeTruthy();
    await userEvent.click(screen.getByRole('button', { name: "View today's trip" }));

    expect(await screen.findByText('Live')).toBeTruthy();
    expect(await screen.findByText(/Trip is active/)).toBeTruthy();
    expect(await screen.findByText(/received 5s ago/)).toBeTruthy();
  });

  it('shows a completed trip without a live "received ago" line', async () => {
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(children)
      .mockResolvedValueOnce({ ok: true, json: async () => ({ trips: [{ tripId: 'trip-1', status: 'completed', studentIds: ['student-a'] }] }) })
      .mockResolvedValueOnce({ ok: true, json: async () => ({ status: 'completed', freshness: 'completed', latest: { sequence: 9, latitude: 26, longitude: 75, capturedAt: 1000, receiveAgeMs: 5000 } }) });
    vi.stubGlobal('fetch', fetchMock);
    render(<App />);

    await screen.findByRole('option', { name: /student-a/ });
    await userEvent.click(screen.getByRole('button', { name: "View today's trip" }));

    expect(await screen.findByText('Trip completed')).toBeTruthy();
    expect(screen.queryByText(/received/)).toBeNull();
  });

  it('shows "no trip" when the child has none that day', async () => {
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(children)
      .mockResolvedValueOnce({ ok: true, json: async () => ({ trips: [] }) });
    vi.stubGlobal('fetch', fetchMock);
    render(<App />);

    await screen.findByRole('option', { name: /student-a/ });
    await userEvent.click(screen.getByRole('button', { name: "View today's trip" }));

    expect(await screen.findByText(/No trip for your child/)).toBeTruthy();
  });

  it('surfaces an error when loading children fails', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: false, status: 401, json: async () => ({}) }));
    render(<App />);
    expect(await screen.findByText(/401/)).toBeTruthy();
  });
});
