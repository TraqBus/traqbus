import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { App } from './App.tsx';

describe('Admin app', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    vi.stubGlobal('crypto', { randomUUID: () => 'generated-id' });
  });

  it('publishes a dated trip, shows confirmation, and lists it on the board', async () => {
    const fetchMock = vi.fn()
      .mockResolvedValueOnce({ status: 201, json: async () => ({ tripId: 'trip-123', status: 'scheduled' }) })
      .mockResolvedValueOnce({ ok: true, status: 200, json: async () => ({ trips: [{ tripId: 'trip-1234abcd', status: 'scheduled', studentIds: ['student-a'] }] }) });
    vi.stubGlobal('fetch', fetchMock);
    render(<App />);

    await userEvent.click(screen.getByRole('button', { name: 'Publish' }));

    expect((await screen.findByRole('status')).textContent).toMatch(/Published trip trip-123/);
    expect(await screen.findByText('Scheduled')).toBeTruthy();
    expect(await screen.findByText('student-a')).toBeTruthy();
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('shows an error when the board load fails', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: false, status: 401, json: async () => ({}) }));
    render(<App />);

    await userEvent.click(screen.getByRole('button', { name: 'Refresh' }));

    expect((await screen.findByRole('alert')).textContent).toMatch(/401/);
  });
});
