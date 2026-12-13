import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { CompliancePanel } from './CompliancePanel.tsx';
import { csvRows, profileRows } from './compliance-export.ts';
import { expiryStatus } from '../../../packages/api-client/src/compliance.ts';

const res = (status: number, body: unknown) => ({ ok: status < 400, status, json: async () => body });
type Route = (init: RequestInit | undefined, url: string) => { status?: number; body: unknown };
function api(routes: Record<string, Route>) {
  const calls: { method: string; url: string; body: unknown }[] = [];
  vi.stubGlobal('fetch', vi.fn(async (url: string, init?: RequestInit) => {
    const method = init?.method ?? 'GET';
    calls.push({ method, url, body: init?.body ? JSON.parse(String(init.body)) : undefined });
    const key = Object.keys(routes).sort((a, b) => b.length - a.length).find(k => { const [m, p] = k.split(' '); return m === method && url.startsWith(p); });
    if (!key) return res(404, { error: 'unexpected ' + method + ' ' + url });
    const r = routes[key](init, url);
    return res(r.status ?? 200, r.body);
  }));
  return calls;
}

const identity = { school: 's1', user: 'disp', role: 'dispatcher' as const };
const bus = (over: Record<string, unknown> = {}) => ({ vehicleId: 'v1', registration: 'DL01AB1234', revision: 3, recordedAt: '2026-12-01T05:00:00Z',
  recordedBy: 'disp', documents: [], driver: null, attendant: null, ...over });

describe('expiry status', () => {
  it('expired before today, expiring within 30 days, valid after', () => {
    expect(expiryStatus('2026-12-12', '2026-12-13')).toBe('expired');
    expect(expiryStatus('2026-12-13', '2026-12-13')).toBe('expiring');
    expect(expiryStatus('2027-01-12', '2026-12-13')).toBe('expiring');
    expect(expiryStatus('2027-01-13', '2026-12-13')).toBe('valid');
    expect(expiryStatus(null, '2026-12-13')).toBe('recorded');
    expect(expiryStatus(undefined, '2026-12-13', false)).toBe('missing');
  });
});

describe('Compliance panel', () => {
  beforeEach(() => { vi.restoreAllMocks(); vi.useRealTimers(); });

  it('colours expired red and expiring amber, with the status in words', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-12-13T06:00:00Z'));
    api({ 'GET /v1/compliance': () => ({ body: { speedLimitKmh: 40, vehicles: [bus({
      documents: [{ kind: 'fitness', number: 'FC1', issueDate: null, expiryDate: '2026-12-01' },
        { kind: 'puc', number: null, issueDate: null, expiryDate: '2026-12-30' },
        { kind: 'insurance', number: 'INS', issueDate: null, expiryDate: '2027-06-30' }],
      driver: { name: 'Ram', licenceNumber: 'DL1', licenceExpiry: '2026-12-20', policeVerificationDate: null, medicalDate: null } })] } }) });
    render(<CompliancePanel identity={identity} />);
    const row = (await screen.findByRole('rowheader', { name: 'DL01AB1234' })).closest('tr')!;
    const cells = within(row).getAllByRole('cell');
    const fitness = cells.find(c => c.textContent?.startsWith('Expired'))!;
    expect(fitness.getAttribute('data-status')).toBe('expired');
    expect(fitness.style.background).toBe('rgb(254, 226, 226)');
    const puc = cells.find(c => c.textContent?.startsWith('Expires'))!;
    expect(puc.getAttribute('data-status')).toBe('expiring');
    expect(within(row).getByText(/Valid to/)).toBeTruthy();
    expect(within(row).getAllByText('Not recorded').length).toBeGreaterThan(0);
    expect(within(row).getByText(/Licence: Expires/)).toBeTruthy();
  });

  it('edits a bus and saves a new revision', async () => {
    const calls = api({
      'GET /v1/compliance': () => ({ body: { speedLimitKmh: 40, vehicles: [bus()] } }),
      'PUT /v1/compliance/vehicles/v1': (init) => ({ body: { vehicle: bus({ revision: 4, ...JSON.parse(String(init!.body)) }) } }),
    });
    render(<CompliancePanel identity={identity} />);
    await userEvent.click(await screen.findByRole('button', { name: 'Edit DL01AB1234' }));
    await userEvent.type(screen.getByLabelText('Permit: Number'), 'P-77');
    await userEvent.type(screen.getByLabelText('Attendant: Licence number'), 'x');
    await userEvent.click(screen.getByRole('button', { name: 'Save' }));
    expect(await screen.findByText(/Enter the attendant name/)).toBeTruthy();
    await userEvent.type(screen.getByLabelText('Attendant: Name'), 'Sita');
    await userEvent.click(screen.getByRole('button', { name: 'Save' }));
    expect(await screen.findByText('Saved compliance for DL01AB1234.')).toBeTruthy();
    expect(calls.find(c => c.method === 'PUT')?.body).toEqual({
      documents: [{ kind: 'permit', number: 'P-77', issueDate: null, expiryDate: null }], driver: null,
      attendant: { name: 'Sita', licenceNumber: 'x', licenceExpiry: null, policeVerificationDate: null, medicalDate: null } });
  });

  it('says so when the load fails', async () => {
    api({ 'GET /v1/compliance': () => ({ status: 500, body: {} }) });
    render(<CompliancePanel identity={identity} />);
    expect(await screen.findByText('Could not load compliance records.')).toBeTruthy();
  });
});

describe('compliance CSV', () => {
  it('one row per bus with document statuses, safe for Excel', () => {
    const rows = profileRows([bus({ registration: '=CMD', documents: [{ kind: 'fitness', number: '0042', issueDate: '2026-01-01', expiryDate: '2026-12-01' }] }) as never], '2026-12-13');
    expect(rows[0].slice(0, 5)).toEqual(['registration', 'registration_number', 'registration_issue', 'registration_expiry', 'registration_status']);
    expect(rows[1].slice(5, 9)).toEqual(['0042', '2026-01-01', '2026-12-01', 'expired']);
    const csv = csvRows(rows);
    expect(csv.startsWith('﻿"registration",')).toBe(true);
    expect(csv).toContain(`"'=CMD"`);
    expect(csv).toContain(`"'0042"`);
  });
});
