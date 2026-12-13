// CSV files from the Compliance panel. They open safely in Excel: a byte order mark for Hindi
// names, every cell quoted, and cells that Excel would read as a formula, or whose leading zero
// it would drop, are kept as text with a leading apostrophe. Column names are the file format and
// stay English.
import { DOCUMENT_KINDS, expiryStatus, type MonthlyReport, type StaffRecord, type VehicleProfile } from '../../../packages/api-client/src/compliance.ts';

type Cell = string | number | null | undefined;

export function csvRows(rows: Cell[][]): string {
  const cell = (value: Cell) => {
    const text = String(value ?? '');
    const safe = /^\s*[=+@-]|^[\t\r\n]|^0\d/.test(text) ? "'" + text : text;
    return '"' + safe.replaceAll('"', '""') + '"';
  };
  return '﻿' + rows.map(row => row.map(cell).join(',')).join('\r\n') + '\r\n';
}

export function downloadCsv(filename: string, rows: Cell[][]) {
  const url = URL.createObjectURL(new Blob([csvRows(rows)], { type: 'text/csv;charset=utf-8' }));
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 0);
}

const STAFF_COLUMNS = ['name', 'licence_number', 'licence_expiry', 'police_verification', 'medical'] as const;
const staffCells = (s: StaffRecord | null) =>
  s ? [s.name, s.licenceNumber, s.licenceExpiry, s.policeVerificationDate, s.medicalDate] : STAFF_COLUMNS.map(() => '');

// One row per bus. Each document has its number, issue and expiry dates, and its status on `today`.
export function profileRows(vehicles: VehicleProfile[], today: string): Cell[][] {
  const header = ['registration',
    ...DOCUMENT_KINDS.flatMap(k => [`${k}_number`, `${k}_issue`, `${k}_expiry`, `${k}_status`]),
    ...STAFF_COLUMNS.map(c => `driver_${c}`), ...STAFF_COLUMNS.map(c => `attendant_${c}`)];
  return [header, ...vehicles.map(v => [
    v.registration,
    ...DOCUMENT_KINDS.flatMap(kind => {
      const doc = v.documents.find(d => d.kind === kind);
      return [doc?.number, doc?.issueDate, doc?.expiryDate, expiryStatus(doc?.expiryDate, today, !!doc)];
    }),
    ...staffCells(v.driver), ...staffCells(v.attendant),
  ])];
}

// The monthly report (#128): one row per bus, every document status at month end.
export function reportRows(report: MonthlyReport): Cell[][] {
  const header = ['month', 'registration', 'trips_run', 'distance_km', 'over_speed_events', `speed_limit_kmh`, 'max_speed_kmh',
    'panic_open', 'panic_genuine', 'panic_accidental', 'panic_test',
    ...DOCUMENT_KINDS.map(k => `${k}_status`), 'driver', 'driver_licence_status', 'attendant'];
  return [header, ...report.vehicles.map(v => [report.month, v.registration, v.tripsRun, v.distanceKm, v.overSpeedEvents, report.speedLimitKmh, v.maxSpeedKmh,
    v.panic.open, v.panic.genuine, v.panic.accidental, v.panic.test,
    ...DOCUMENT_KINDS.map(k => v.documents[k]), v.driver, v.driverLicence, v.attendant])];
}
