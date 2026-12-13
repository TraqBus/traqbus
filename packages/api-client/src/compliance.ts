// Compliance types and pure helpers (ADR 0015), shared by the admin panel and its tests.
export const DOCUMENT_KINDS = ['registration', 'fitness', 'permit', 'insurance', 'puc', 'speedGovernor', 'gps', 'cctv', 'firstAid', 'fireExtinguisher'] as const;
export type DocumentKind = typeof DOCUMENT_KINDS[number];
export type ComplianceDocument = { kind: DocumentKind; number: string | null; issueDate: string | null; expiryDate: string | null };
export type StaffRecord = { name: string; licenceNumber: string | null; licenceExpiry: string | null; policeVerificationDate: string | null; medicalDate: string | null };
export type ComplianceProfile = { documents: ComplianceDocument[]; driver: StaffRecord | null; attendant: StaffRecord | null };
export type VehicleProfile = ComplianceProfile & {
  vehicleId: string; registration: string; revision: number | null; recordedAt: string | null; recordedBy: string | null;
};
// vahan: whether a VAHAN provider is configured (ADR 0015); the lookup button shows only then.
export type SchoolProfiles = { vehicles: VehicleProfile[]; speedLimitKmh: number; vahan?: boolean };
export type VahanRecord = { registration: string; fitnessExpiry: string | null; permitExpiry: string | null; insuranceExpiry: string | null; pucExpiry: string | null; source: string };

// missing: nothing recorded. recorded: recorded without an expiry date.
export type ExpiryStatus = 'missing' | 'recorded' | 'expired' | 'expiring' | 'valid';
export const EXPIRING_DAYS = 30;

// Status of an expiry date on a given day (both YYYY-MM-DD). Expiring: within 30 days, inclusive.
export function expiryStatus(expiry: string | null | undefined, today: string, present = true): ExpiryStatus {
  if (!present) return 'missing';
  if (!expiry) return 'recorded';
  if (expiry < today) return 'expired';
  const days = (Date.parse(expiry + 'T00:00:00Z') - Date.parse(today + 'T00:00:00Z')) / 86_400_000;
  return days <= EXPIRING_DAYS ? 'expiring' : 'valid';
}

// Today as YYYY-MM-DD in India (the schools' time zone), whatever the device clock zone is.
export function indiaToday(now = Date.now()): string {
  return new Date(now + 330 * 60_000).toISOString().slice(0, 10);
}

// Monthly report (#128). Document statuses are as on the last day of the month.
export type PanicOutcomes = { open: number; genuine: number; accidental: number; test: number };
export type ReportVehicle = {
  vehicleId: string; registration: string; tripsRun: number; distanceKm: number | null;
  overSpeedEvents: number | null; maxSpeedKmh: number | null; panic: PanicOutcomes;
  documents: Record<DocumentKind, ExpiryStatus>; driverLicence: ExpiryStatus; driver: string | null; attendant: string | null;
};
export type MonthlyReport = {
  schoolId: string; month: string; monthEnd: string; speedLimitKmh: number; generatedAt: string;
  tripsWithoutBus: number; vehicles: ReportVehicle[]; auditHead?: { seq: number; hash: string } | null;
};
// The trip audit log check (#100): the first broken link, if any, and the chain head.
export type ChainReport = { ok: boolean; checked: number; head: { seq: number; hash: string; at: string } | null; firstBroken: { seq: number; reason: string } | null };

// The month before the given India day (YYYY-MM-DD), as YYYY-MM: the report most often wanted.
export function previousMonth(today: string): string {
  const [y, m] = today.split('-').map(Number);
  return m === 1 ? `${y - 1}-12` : `${y}-${String(m - 1).padStart(2, '0')}`;
}
