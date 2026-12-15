// Per-bus compliance profile (#99, ADR 0016). For each vehicle the school records the documents a
// school bus needs and its driver and attendant. Each save is a new revision (018 migration), so
// a month-end report can be rebuilt as it was. Dispatchers of the school only.
import type { Pool } from 'pg';
import { TripProblem } from '../trips/postgres.ts';
import type { SchoolActor } from '../trips/trip.ts';
import { isServiceDate } from '../trips/validation.ts';

export const DOCUMENT_KINDS = ['registration', 'fitness', 'permit', 'insurance', 'puc', 'speedGovernor',
  'gps', 'cctv', 'firstAid', 'fireExtinguisher'] as const;
export type DocumentKind = typeof DOCUMENT_KINDS[number];
export type ComplianceDocument = { kind: DocumentKind; number: string | null; issueDate: string | null; expiryDate: string | null };
export type Staff = {
  name: string; licenceNumber: string | null; licenceExpiry: string | null;
  policeVerificationDate: string | null; medicalDate: string | null;
};
export type Profile = { documents: ComplianceDocument[]; driver: Staff | null; attendant: Staff | null };
export type VehicleProfile = Profile & {
  vehicleId: string; registration: string; revision: number | null; recordedAt: string | null; recordedBy: string | null;
};

function invalid(message: string): never { throw new TripProblem(400, message); }

function fieldText(value: unknown, label: string): string | null {
  if (value === undefined || value === null) return null;
  if (typeof value !== 'string' || value.length > 160 || /[\u0000-\u001f\u007f]/u.test(value)) {
    return invalid(`${label} must be text of at most 160 characters`);
  }
  return value.trim() || null;
}

function fieldDate(value: unknown, label: string): string | null {
  if (value === undefined || value === null || value === '') return null;
  if (!isServiceDate(value)) return invalid(`${label} must be a date (YYYY-MM-DD)`);
  return value;
}

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function staff(value: unknown, label: string): Staff | null {
  if (value === undefined || value === null) return null;
  if (!isObject(value)) return invalid(`Invalid ${label} details`);
  const name = fieldText(value.name, `${label} name`);
  if (!name) return invalid(`${label} name required`);
  return {
    name,
    licenceNumber: fieldText(value.licenceNumber, 'Licence number'),
    licenceExpiry: fieldDate(value.licenceExpiry, 'Licence expiry'),
    policeVerificationDate: fieldDate(value.policeVerificationDate, 'Police verification date'),
    medicalDate: fieldDate(value.medicalDate, 'Medical date'),
  };
}

// A profile from a request body. Unknown fields are ignored; a document with nothing filled in is dropped.
export function parseProfile(body: Record<string, unknown>): Profile {
  const raw = body.documents ?? [];
  if (!Array.isArray(raw) || raw.length > DOCUMENT_KINDS.length) return invalid('documents must be a list of at most 10');
  const seen = new Set<DocumentKind>();
  const documents: ComplianceDocument[] = [];
  for (const doc of raw as unknown[]) {
    if (!isObject(doc) || !DOCUMENT_KINDS.includes(doc.kind as DocumentKind)) return invalid('Unknown document kind');
    const kind = doc.kind as DocumentKind;
    if (seen.has(kind)) return invalid('Each document kind may appear once');
    seen.add(kind);
    const number = fieldText(doc.number, 'Document number');
    const issueDate = fieldDate(doc.issueDate, 'Issue date');
    const expiryDate = fieldDate(doc.expiryDate, 'Expiry date');
    if (expiryDate && issueDate && expiryDate < issueDate) return invalid('Expiry date is before the issue date');
    if (number || issueDate || expiryDate) documents.push({ kind, number, issueDate, expiryDate });
  }
  documents.sort((a, b) => DOCUMENT_KINDS.indexOf(a.kind) - DOCUMENT_KINDS.indexOf(b.kind));
  return { documents, driver: staff(body.driver, 'Driver'), attendant: staff(body.attendant, 'Attendant') };
}

export function requireDispatcher(actor: SchoolActor) {
  if (actor.role !== 'dispatcher') throw new TripProblem(403, 'Action not allowed');
}

const SELECT = `
  SELECT v.id AS "vehicleId", v.registration, p.revision::float8 AS revision, p.recorded_at AS "recordedAt",
         p.recorded_by AS "recordedBy", coalesce(p.documents, '[]'::jsonb) AS documents, p.driver, p.attendant
  FROM vehicles v LEFT JOIN LATERAL (
    SELECT revision, recorded_at, recorded_by, documents, driver, attendant FROM vehicle_compliance_versions c
    WHERE c.school_id = v.school_id AND c.vehicle_id = v.id ORDER BY revision DESC LIMIT 1
  ) p ON true`;

export function profileStore(pool: Pool) {
  return {
    async list(actor: SchoolActor): Promise<{ vehicles: VehicleProfile[]; speedLimitKmh: number }> {
      requireDispatcher(actor);
      const [vehicles, school] = await Promise.all([
        pool.query<VehicleProfile>(`${SELECT} WHERE v.school_id = $1 ORDER BY v.registration COLLATE "C", v.id`, [actor.schoolId]),
        pool.query<{ speedLimitKmh: number }>('SELECT speed_limit_kmh AS "speedLimitKmh" FROM school_speed_limits WHERE school_id = $1 ORDER BY recorded_at DESC, revision DESC LIMIT 1', [actor.schoolId]),
      ]);
      return { vehicles: vehicles.rows, speedLimitKmh: school.rows[0]?.speedLimitKmh ?? 40 };
    },

    async registration(actor: SchoolActor, vehicleId: string): Promise<string | undefined> {
      requireDispatcher(actor);
      const { rows } = await pool.query<{ registration: string }>(
        'SELECT registration FROM vehicles WHERE school_id = $1 AND id = $2', [actor.schoolId, vehicleId]);
      return rows[0]?.registration;
    },

    // Saves a new revision. Clearing a profile is a revision with nothing in it.
    async save(actor: SchoolActor, vehicleId: string, data: Profile): Promise<VehicleProfile> {
      requireDispatcher(actor);
      const { rowCount } = await pool.query(
        `INSERT INTO vehicle_compliance_versions (school_id, vehicle_id, recorded_by, documents, driver, attendant)
         SELECT school_id, id, $3, $4::jsonb, $5::jsonb, $6::jsonb FROM vehicles WHERE school_id = $1 AND id = $2`,
        [actor.schoolId, vehicleId, actor.userId, JSON.stringify(data.documents),
          data.driver && JSON.stringify(data.driver), data.attendant && JSON.stringify(data.attendant)]);
      if (!rowCount) throw new TripProblem(404, 'Vehicle not found');
      const { rows: [saved] } = await pool.query<VehicleProfile>(`${SELECT} WHERE v.school_id = $1 AND v.id = $2`, [actor.schoolId, vehicleId]);
      return saved;
    },

    async setSpeedLimit(actor: SchoolActor, limit: number): Promise<void> {
      requireDispatcher(actor);
      await pool.query('INSERT INTO school_speed_limits (school_id, speed_limit_kmh) VALUES ($1, $2)', [actor.schoolId, limit]);
    },
  };
}
export type ProfileStore = ReturnType<typeof profileStore>;
