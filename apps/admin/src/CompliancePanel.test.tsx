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
    expect(within(row).getByText(/Expiry entered:/)).toBeTruthy();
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

describe('monthly report', () => {
  const docs = Object.fromEntries(['registration', 'fitness', 'permit', 'insurance', 'puc', 'speedGovernor', 'gps', 'cctv', 'firstAid', 'fireExtinguisher'].map(k => [k, 'valid']));
  const report = { schoolId: 's1', month: '2026-11', monthEnd: '2026-11-30', speedLimitKmh: 40, generatedAt: '2026-12-13T06:00:00Z', tripsWithoutBus: 2,
    vehicles: [{ vehicleId: 'v1', registration: 'DL01AB1234', tripsRun: 40, distanceKm: 812.4, overSpeedEvents: 3, maxSpeedKmh: 52,
      panic: { open: 0, genuine: 1, accidental: 1, test: 0 }, documents: { ...docs, fitness: 'expired', permit: 'missing' }, driverLicence: 'valid', driver: 'Ram', attendant: null }] };

  it('loads a month, shows the summary, prints and exports', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-12-13T06:00:00Z'));
    const calls = api({ 'GET /v1/compliance/report': () => ({ body: report }), 'GET /v1/compliance': () => ({ body: { speedLimitKmh: 40, vehicles: [bus()] } }) });
    const print = vi.fn();
    vi.stubGlobal('print', print);
    vi.stubGlobal('URL', Object.assign(URL, { createObjectURL: vi.fn(() => 'blob:x'), revokeObjectURL: vi.fn() }));
    render(<CompliancePanel identity={identity} />);
    expect((await screen.findByLabelText('Month') as HTMLInputElement).value).toBe('2026-11');
    await userEvent.click(screen.getByRole('button', { name: 'Show report' }));
    expect(await screen.findByText('Expired: Fitness certificate. Not recorded: Permit')).toBeTruthy();
    expect(screen.getByText('2 trips ran without a bus chosen and are not counted below.')).toBeTruthy();
    expect(screen.getByText('3 (top 52 km/h)')).toBeTruthy();
    expect(screen.getByText('2: 1 genuine, 1 accidental, 0 test, 0 open')).toBeTruthy();
    expect(calls.some(c => c.url.endsWith('/v1/compliance/report?month=2026-11'))).toBe(true);
    await userEvent.click(screen.getByRole('button', { name: 'Print' }));
    expect(print).toHaveBeenCalled();
    const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});
    await userEvent.click(screen.getAllByRole('button', { name: 'Download CSV' })[1]);
    expect(click).toHaveBeenCalled();
  });

  it('report CSV has every document status', async () => {
    const { reportRows } = await import('./compliance-export.ts');
    const rows = reportRows(report as never);
    expect(rows[1].slice(0, 7)).toEqual(['2026-11', 'DL01AB1234', 40, 812.4, 3, 40, 52]);
    expect(rows[0]).toContain('fitness_status');
    expect(rows[1]).toContain('expired');
  });
});

describe('VAHAN check', () => {
  it('is hidden without a provider', async () => {
    api({ 'GET /v1/compliance': () => ({ body: { speedLimitKmh: 40, vahan: false, vehicles: [bus()] } }) });
    render(<CompliancePanel identity={identity} />);
    await userEvent.click(await screen.findByRole('button', { name: 'Edit DL01AB1234' }));
    expect(screen.queryByRole('button', { name: 'Check with VAHAN' })).toBeNull();
  });

  it('shows the register dates and copies them into the form, without saving', async () => {
    const calls = api({
      'GET /v1/compliance': () => ({ body: { speedLimitKmh: 40, vahan: true, vehicles: [bus()] } }),
      'POST /v1/compliance/vehicles/v1/vahan': () => ({ body: { record: { registration: 'DL01AB1234', fitnessExpiry: '2027-04-15', permitExpiry: null,
        insuranceExpiry: '2027-04-28', pucExpiry: '2026-04-10', source: 'fixture' } } }),
    });
    render(<CompliancePanel identity={identity} />);
    await userEvent.click(await screen.findByRole('button', { name: 'Edit DL01AB1234' }));
    await userEvent.click(screen.getByRole('button', { name: 'Check with VAHAN' }));
    expect(await screen.findByText(/VAHAN has these expiry dates for DL01AB1234/)).toBeTruthy();
    await userEvent.click(screen.getByRole('button', { name: 'Copy these dates into the form' }));
    expect((screen.getByLabelText('Fitness certificate: Expiry date') as HTMLInputElement).value).toBe('2027-04-15');
    expect((screen.getByLabelText('Permit: Expiry date') as HTMLInputElement).value).toBe('');
    expect(calls.some(c => c.method === 'PUT')).toBe(false);
  });
});

describe('audit log check', () => {
  it('reports an intact chain and a broken one', async () => {
    let ok = true;
    api({
      'GET /v1/compliance/audit': () => ({ body: ok
        ? { ok: true, checked: 12, head: { seq: 12, hash: 'ab'.repeat(32), at: '2026-12-13T05:00:00Z' }, firstBroken: null }
        : { ok: false, checked: 3, head: { seq: 3, hash: 'cd'.repeat(32), at: '2026-12-13T05:00:00Z' }, firstBroken: { seq: 4, reason: 'link does not match the previous row' } } }),
      'GET /v1/compliance': () => ({ body: { speedLimitKmh: 40, vehicles: [] } }),
    });
    render(<CompliancePanel identity={identity} />);
    await userEvent.click(await screen.findByRole('button', { name: 'Check the audit log' }));
    expect(await screen.findByText(`Intact: 12 entries checked. Latest entry 12, fingerprint ${'ab'.repeat(32)}.`)).toBeTruthy();
    ok = false;
    await userEvent.click(screen.getByRole('button', { name: 'Check the audit log' }));
    expect(await screen.findByText(/Broken at entry 4\. The 3 entries before it are intact/)).toBeTruthy();
  });
});
