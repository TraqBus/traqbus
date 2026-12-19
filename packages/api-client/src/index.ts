// One typed client for the Traqbus API, shared by the web panels and the native apps.
// Identity is pluggable: an AuthAdapter turns a session into request headers. Swapping the
// identity provider (Clerk today; Zitadel, Keycloak or Better Auth later) means writing one
// new adapter. Nothing else changes.
import type { Lang, ReasonCode } from '../../i18n/src/index.ts';
import type { ChainReport, ComplianceProfile, MonthlyReport, SchoolProfiles, VahanRecord, VehicleProfile } from './compliance.ts';
import { operations } from './operations.ts';
export * from './operations.ts';
export type Role = 'dispatcher' | 'crew' | 'guardian';
export type Session = { school: string; user: string; role: Role };
export type TripStatus = 'scheduled' | 'active' | 'completed' | 'cancelled';
export type Freshness = 'fresh' | 'stale' | 'unavailable' | 'completed';
export type LocationSource = 'phone' | 'device';
export type Membership = { schoolId: string; role: Role; schoolName?: string | null };
// name and class (ADR 0017): null when the school's roster gave none.
export type Student = { studentId: string; rosterNumber: string; name?: string | null; class?: string | null };
// "Name (Class)", or null when there is no name (callers then show the roll number).
export const studentName = (s: { name?: string | null; class?: string | null }) => (s.name ? (s.class ? `${s.name} (${s.class})` : s.name) : null);
// Trip exceptions (ADR 0015). A delay is advisory and shown while the trip is scheduled or active;
// the note is for the school (guardians never get it).
export type TripDelay = { minutes: number; reportedAt: string; note?: string | null };
// crewId, vehicleId, registration and locationSource: dispatchers and crew only; cancelReason, cancelReasonCode
// and signalLost (a silent crew phone, the location is not updating): dispatchers only.
export type TripRow = { tripId: string; status: TripStatus; studentIds: string[]; delay?: TripDelay | null;
  crewId?: string; vehicleId?: string | null; registration?: string | null; locationSource?: LocationSource; cancelReason?: string | null;
  cancelReasonCode?: ReasonCode | null; signalLost?: boolean;
  studentCount?: number | null; routeName?: string | null; crewName?: string | null; vehicleRegistration?: string | null;
  plannedStart?: string | null };
export type CancelResult = { tripId: string; status: 'cancelled'; reason: string; reasonCode: ReasonCode | null; cancelledAt: string };
export type OfficeEndResult = { tripId: string; status: 'completed'; reason: string; endedAt: string; finalSequence: number };
export type DelayResult = { tripId: string; status: TripStatus; delay: TripDelay | null };
export type Reassignment = { crewId?: string; vehicleId?: string | null; locationSource?: LocationSource };
export type ReassignResult = { tripId: string; status: TripStatus; crewId: string; vehicleId: string | null; registration: string | null;
  locationSource: LocationSource; changed: boolean };
export type CrewMember = { userId: string; name: string | null };
export type Plan = {
  tripId: string; serviceDate: string; crewId: string; studentIds: string[];
  locationSource?: LocationSource; vehicleId?: string; routeId?: string; plannedStart?: string;
};
export type RepeatResult = { fromDate: string | null; created: number; existing: number;
  skipped: { tripId: string; reason: 'crewUnavailable' | 'routeArchived' | 'noActiveDevice' | 'busOutOfUse' | 'alreadyRepeated' }[] };
export type PublishResult = { status: number; body: { tripId?: string; status?: TripStatus; error?: string } };
export type LatestFix = {
  sequence?: number; latitude: number; longitude: number; capturedAt: number;
  receiveAgeMs: number; source: LocationSource;
};
export type StopRef = { id: string; name: string };
export type StopEta = { etaSeconds: number; basis: 'route' | 'direct' };
// stop and eta: the child's stop on the trip's route and the server's estimate (ADR 0010).
// attendance: the child's latest boarding mark on this trip (ADR 0012); null when unmarked.
// eta while stale is the last estimate, to be shown with the position's age.
// cancelReason: the reason the school picked from the fixed list, for a cancelled trip (ADR 0015).
export type AttendanceState = 'boarded' | 'dropped' | 'absent';
export type Snapshot = { status: TripStatus; freshness: Freshness; latest: LatestFix | null; stop?: StopRef | null; eta?: StopEta | null;
  attendance?: { state: AttendanceState; at: number } | null; delay?: TripDelay | null; cancelReason?: ReasonCode | null };
export type MarkKind = AttendanceState | 'cleared';
export type AttendanceRow = { studentId: string; rosterNumber: string; name?: string | null; class?: string | null; state: AttendanceState | null; at: number | null };
// A report message as a code (packages/i18n/src/roster.ts); the English strings carry the same text.
export type ImportNote = { code: string; vars?: Record<string, string | number> };
export type ImportRow = { line: number; roll: string; name?: string | null; class?: string | null; action: 'create' | 'update' | 'unchanged' | 'error'; errors: string[]; warnings: string[]; changes: string[];
  notes?: { errors: ImportNote[]; warnings: ImportNote[]; changes: ImportNote[] } };
export type ImportReport = { applied: boolean; planHash: string; keyType?: 'admission' | 'class_roll' | 'roll'; fileError?: string; fileErrorNote?: ImportNote;
  notInFile: number; phonesRemoved: number; rows: ImportRow[];
  summary: { create: number; update: number; unchanged: number; error: number } };
export type Mark = { studentId: string; kind: MarkKind; recordedAt: number; clientEventId: string; source?: 'manual' | 'qr' };
export type DeviceKind = 'ais140' | 'vendor_feed' | 'other';
export type FleetDevice = { id: string; kind: DeviceKind; activatedAt: string | null; revokedAt: string | null; lastSeenAt: string | null;
  // Running trip on this bus while this unit has been silent for over 10 minutes (#98).
  silentOnTrip?: string | null };
// routeId: the bus's usual route.
export type VehicleDetails = { capacity?: number | null; active?: boolean; routeId?: string | null };
export type Vehicle = VehicleDetails & { id: string; registration: string; activeTripId?: string | null; devices: FleetDevice[] };
// Panic incidents (ADR 0011): dispatchers only.
export type Resolution = 'genuine' | 'accidental' | 'test';
// Invitations (ADR 0014). The code is returned once, when made; lists never include it.
export type InviteStatus = 'pending' | 'claimed' | 'expired' | 'revoked';
export type Invitation = {
  id: string; role: 'guardian' | 'crew'; studentId: string | null; rosterNumber: string | null; phone: string | null; name: string | null;
  status: InviteStatus; createdAt: string; createdBy: string; expiresAt: string; claimedAt: string | null; revokedAt: string | null;
};
export type IssuedInvite = { invitation: Invitation; code: string };
export type NewInvite = { role: 'guardian'; studentId: string; phone: string; name?: string } | { role: 'crew'; name: string };
// People with access to a school, and removing it (dispatcher; .engineering/releases/remove-access.md).
export type MemberRole = 'dispatcher' | 'crew' | 'guardian';
export type OpenTrip = { tripId: string; serviceDate: string; status: 'scheduled' | 'active' };
export type Member = {
  userId: string; role: MemberRole; name: string | null; you: boolean; rosterNumbers: string[]; phones: string[]; openTrips: OpenTrip[];
  status: 'active' | 'removed'; removedAt: string | null; removedBy: string | null; removeReason: string | null;
  restoredAt: string | null; restoredBy: string | null; restorable: boolean;
};
export type Removal = { member: Member; removed: boolean; cancelledInvitations: number };
export type Restoration = { member: Member; restored: boolean };
export type ClaimRefusal = 'invalid' | 'expired' | 'used' | 'cancelled' | 'loginDisabled' | 'tooManyTries' | 'phoneRequired' | 'phoneMismatch';
export type ClaimResult = { schoolId: string; role: 'guardian' | 'crew'; studentId: string | null };

export type Incident = {
  // fromCrew: SOS in the crew app, not the button on the bus. registration is then the route when the trip has no bus.
  id: string; vehicleId: string | null; registration: string; fromCrew?: boolean; tripId: string | null; crewId: string | null;
  openedAt: string; lastPressAt: string; presses: number; latitude: number | null; longitude: number | null; lastLatitude: number | null; lastLongitude: number | null;
  acknowledgedAt: string | null; acknowledgedBy: string | null;
  resolvedAt: string | null; resolvedBy: string | null; resolution: Resolution | null; note: string | null;
};
// The crew's view: open incidents on their own running trips (read only).
export type CrewIncident = { id: string; registration: string; tripId: string; openedAt: string; lastPressAt: string; presses: number; acknowledgedAt: string | null };
export type DelayedPanic = { vehicleId: string; registration: string; capturedAt: number | null; receivedAt: string };
// language: null until the guardian has chosen one (the app then asks once).
export type AlertPreferences = { leadMinutes: number; options: number[]; default: number; language: Lang | null };
export type RouteStop = { id: string; name: string; lat: number; lng: number; time?: string | null };
export type Route = { id: string; name: string; version: number; stops: RouteStop[] };
export type StopAssignment = { studentId: string; stopId: string };
export type RouteEdit = { name: string; stops: RouteStop[]; version?: number; reassign?: Record<string, string>; restore?: boolean };
export type Fix = { sequence: number; latitude: number; longitude: number; capturedAt: number };
export type StartResult = { status: TripStatus; captureSession: string };
export type FixResult = { outcome: 'recorded' | 'duplicate' };
export type EndResult = { status: TripStatus };

export interface AuthAdapter {
  headers(session: Session): Promise<Record<string, string>>;
}

export class ApiError extends Error {
  readonly status: number;
  readonly body: unknown;
  constructor(status: number, body: unknown = null) {
    super(`Request failed (${status})`);
    this.status = status;
    this.body = body;
  }
}

// A fix refused because the trip is over (the office ended it, ADR 0015): stop capturing, do not retry.
export const tripOver = (error: unknown) =>
  error instanceof ApiError && error.status === 409 && (error.body as { error?: unknown } | null)?.error === 'Trip is not active';

export type ClientOptions = { baseUrl?: string; auth: AuthAdapter };

export function createClient({ baseUrl = '', auth }: ClientOptions) {
  async function call(session: Session, path: string, method: 'GET' | 'POST' | 'PUT' | 'DELETE', body?: unknown): Promise<Response> {
    const headers = await auth.headers(session);
    // Resolve fetch per call so tests and runtimes can substitute it.
    return globalThis.fetch(baseUrl + path, {
      method,
      headers: body === undefined ? headers : { ...headers, 'content-type': 'application/json' },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  }
  async function json<T>(session: Session, path: string, method: 'GET' | 'POST' | 'PUT' | 'DELETE' = 'GET', body?: unknown): Promise<T> {
    const response = await call(session, path, method, body);
    if (!response.ok) throw new ApiError(response.status, await response.json().catch(() => null));
    return (await response.json()) as T;
  }
  const trip = (tripId: string) => `/v1/trips/${encodeURIComponent(tripId)}`;
  const route = (routeId: string) => `/v1/routes/${encodeURIComponent(routeId)}`;

  async function blob(session: Session, path: string): Promise<Blob> {
    const response = await call(session, path, 'GET');
    if (!response.ok) throw new ApiError(response.status, await response.json().catch(() => null));
    return response.blob();
  }

  return {
    ...operations(json, blob),
    // Schools and roles of the signed-in user (school and role headers are ignored here).
    memberships: async (s: Session) => (await json<{ memberships: Membership[] }>(s, '/v1/me')).memberships,
    // Dispatcher roster; truncated is true when the school has more than the 5000 returned.
    listCrew: async (s: Session) => (await json<{ crew: CrewMember[] }>(s, '/v1/crew')).crew,
    listRoster: (s: Session) => json<{ students: Student[]; truncated?: boolean }>(s, '/v1/students'),
    listStudents: async (s: Session) => (await json<{ students: Student[] }>(s, '/v1/students')).students,
    listTrips: async (s: Session, serviceDate: string) =>
      (await json<{ trips: TripRow[] }>(s, `/v1/trips?serviceDate=${encodeURIComponent(serviceDate)}`)).trips,
    getSnapshot: (s: Session, tripId: string, studentId: string) =>
      json<Snapshot>(s, `${trip(tripId)}/students/${encodeURIComponent(studentId)}`),
    // Publishing reports the status instead of throwing, so the admin UI can explain 409/422.
    publishTrip: async (s: Session, plan: Plan): Promise<PublishResult> => {
      const response = await call(s, '/v1/trips', 'POST', plan);
      return { status: response.status, body: await response.json().catch(() => ({})) };
    },
    repeatTrips: (s: Session, serviceDate: string, preview = false, fromDate?: string) =>
      json<RepeatResult>(s, '/v1/trips/repeat', 'POST', { serviceDate, preview, ...(fromDate ? { fromDate } : {}) }),
    startTrip: (s: Session, tripId: string) => json<StartResult>(s, `${trip(tripId)}/start`, 'POST'),
    recordFix: (s: Session, tripId: string, captureSession: string, fix: Fix) =>
      json<FixResult>(s, `${trip(tripId)}/fixes`, 'POST', { captureSession, ...fix }),
    endTrip: (s: Session, tripId: string, captureSession: string, finalSequence: number) =>
      json<EndResult>(s, `${trip(tripId)}/end`, 'POST', { captureSession, finalSequence }),
    // Trip exceptions (ADR 0015). Cancel and reassign: dispatcher, scheduled trips only (409 otherwise).
    // Delay: dispatcher or the trip's crew, 5 to 120 minutes, while scheduled or active.
    // endTripByOffice: dispatcher, active trips only, for example when the crew phone died.
    cancelTrip: (s: Session, tripId: string, reason: string, reasonCode?: ReasonCode) =>
      json<CancelResult>(s, `${trip(tripId)}/cancel`, 'POST', { reason, ...(reasonCode ? { reasonCode } : {}) }),
    endTripByOffice: (s: Session, tripId: string, reason: string) => json<OfficeEndResult>(s, `${trip(tripId)}/office-end`, 'POST', { reason }),
    reportDelay: (s: Session, tripId: string, minutes: number, note?: string) =>
      json<DelayResult>(s, `${trip(tripId)}/delay`, 'POST', { minutes, ...(note ? { note } : {}) }),
    reassignTrip: (s: Session, tripId: string, change: Reassignment) => json<ReassignResult>(s, `${trip(tripId)}/reassign`, 'POST', change),
    // Roster CSV import (dispatcher). apply false previews; apply true writes only if no row has an error.
    // Apply sends back the preview's planHash; the server refuses (409) if the plan changed since.
    importRoster: (s: Session, csv: string, apply: boolean, planHash?: string) => json<ImportReport>(s, '/v1/roster/import', 'POST', { csv, apply, planHash }),
    // Boarding marks (trip crew marks; crew and dispatchers read). Retry a failed mark with the same clientEventId.
    listAttendance: async (s: Session, tripId: string) => (await json<{ students: AttendanceRow[] }>(s, `${trip(tripId)}/attendance`)).students,
    markAttendance: (s: Session, tripId: string, mark: Mark) =>
      json<{ state: AttendanceState | null; at: number | null }>(s, `${trip(tripId)}/attendance`, 'POST', mark),
    // Guardians register each device for push; remove it on sign-out or account switch.
    registerPushToken: (s: Session, token: string, platform: 'ios' | 'android' | 'web') =>
      json<{ registered: boolean }>(s, '/v1/push-tokens', 'PUT', { token, platform }),
    removePushToken: (s: Session, token: string) => json<{ removed: boolean }>(s, '/v1/push-tokens', 'DELETE', { token }),
    // Vehicles and tracking devices (dispatcher). The secret is returned once, never again.
    listVehicles: async (s: Session) => (await json<{ vehicles: Vehicle[] }>(s, '/v1/vehicles')).vehicles,
    putVehicle: (s: Session, vehicleId: string, registration: string, details: VehicleDetails = {}) =>
      json<{ vehicle: { id: string; registration: string } }>(s, `/v1/vehicles/${encodeURIComponent(vehicleId)}`, 'PUT', { registration, ...details }),
    addDevice: (s: Session, vehicleId: string, deviceId: string, kind: DeviceKind) =>
      json<{ device: FleetDevice; secret?: string }>(s, `/v1/vehicles/${encodeURIComponent(vehicleId)}/devices`, 'POST', { deviceId, kind }),
    revokeDevice: (s: Session, vehicleId: string, deviceId: string) =>
      json<{ revoked: boolean }>(s, `/v1/vehicles/${encodeURIComponent(vehicleId)}/devices/${encodeURIComponent(deviceId)}/revoke`, 'POST'),
    listIncidents: (s: Session) => json<{ incidents: Incident[]; delayed: DelayedPanic[] }>(s, '/v1/incidents'),
    crewIncidents: async (s: Session) => (await json<{ incidents: CrewIncident[] }>(s, '/v1/incidents')).incidents,
    acknowledgeIncident: async (s: Session, id: string) =>
      (await json<{ incident: Incident }>(s, `/v1/incidents/${encodeURIComponent(id)}/acknowledge`, 'POST')).incident,
    resolveIncident: async (s: Session, id: string, resolution: Resolution, note?: string) =>
      (await json<{ incident: Incident }>(s, `/v1/incidents/${encodeURIComponent(id)}/resolve`, 'POST', { resolution, ...(note ? { note } : {}) })).incident,
    // Any signed-in person (no school needed): claim an invite code. A refusal is an ApiError whose
    // body.reason is a ClaimRefusal.
    claimInvitation: (s: Session, code: string) => json<ClaimResult>(s, '/v1/invitations/claim', 'POST', { code }),
    listInvitations: async (s: Session) => (await json<{ invitations: Invitation[] }>(s, '/v1/invitations')).invitations,
    createInvitation: (s: Session, invite: NewInvite) => json<IssuedInvite>(s, '/v1/invitations', 'POST', invite),
    bulkInvitations: async (s: Session, options: { studentIds?: string[]; replacePending?: boolean } = {}) =>
      (await json<{ invites: IssuedInvite[] }>(s, '/v1/invitations/bulk', 'POST', options)).invites,
    listMembers: async (s: Session) => (await json<{ members: Member[] }>(s, '/v1/members')).members,
    removeMember: (s: Session, userId: string, role: MemberRole, reason: string) =>
      json<Removal>(s, `/v1/members/${encodeURIComponent(userId)}/${role}/remove`, 'POST', { reason }),
    // Undo a removal made in the office in the last 24 hours (parents and crew).
    restoreMember: (s: Session, userId: string, role: MemberRole) =>
      json<Restoration>(s, `/v1/members/${encodeURIComponent(userId)}/${role}/restore`, 'POST'),
    revokeInvitation: async (s: Session, id: string) =>
      (await json<{ invitation: Invitation }>(s, `/v1/invitations/${encodeURIComponent(id)}/revoke`, 'POST')).invitation,
    getAlertPreferences: (s: Session) => json<AlertPreferences>(s, '/v1/alert-preferences'),
    setAlertPreferences: (s: Session, leadMinutes: number) => json<AlertPreferences>(s, '/v1/alert-preferences', 'PUT', { leadMinutes }),
    setLanguage: (s: Session, language: Lang) => json<AlertPreferences>(s, '/v1/alert-preferences', 'PUT', { language }),
    // Routes (dispatcher edits; crew reads). Edits send the loaded version; 409 means reload.
    listRoutes: async (s: Session) => (await json<{ routes: Route[] }>(s, '/v1/routes')).routes,
    putRoute: async (s: Session, routeId: string, edit: RouteEdit) =>
      (await json<{ route: Route }>(s, `${route(routeId)}`, 'PUT', edit)).route,
    deleteRoute: (s: Session, routeId: string) => json<{ deleted?: boolean; archived?: boolean }>(s, route(routeId), 'DELETE'),
    listAssignments: async (s: Session, routeId: string) =>
      (await json<{ assignments: StopAssignment[] }>(s, `${route(routeId)}/assignments`)).assignments,
    putAssignments: async (s: Session, routeId: string, assignments: StopAssignment[]) =>
      (await json<{ assignments: StopAssignment[] }>(s, `${route(routeId)}/assignments`, 'PUT', { assignments })).assignments,
    assignStudent: (s: Session, routeId: string, studentId: string, stopId: string) =>
      json<StopAssignment>(s, `${route(routeId)}/assignments/${encodeURIComponent(studentId)}`, 'PUT', { stopId }),
    unassignStudent: (s: Session, routeId: string, studentId: string) =>
      json<{ studentId: string; stopId: null }>(s, `${route(routeId)}/assignments/${encodeURIComponent(studentId)}`, 'DELETE'),
    // Compliance (dispatcher, ADR 0016). Each save is a new revision; clearing saves an empty one.
    listCompliance: (s: Session) => json<SchoolProfiles>(s, '/v1/compliance'),
    saveCompliance: async (s: Session, vehicleId: string, profile: ComplianceProfile) =>
      (await json<{ vehicle: VehicleProfile }>(s, `/v1/compliance/vehicles/${encodeURIComponent(vehicleId)}`, 'PUT', profile)).vehicle,
    setSpeedLimit: (s: Session, speedLimitKmh: number) => json<{ speedLimitKmh: number }>(s, '/v1/compliance/settings', 'PUT', { speedLimitKmh }),
    // Read only: the dispatcher compares and saves. 501 when no provider is configured.
    vahanLookup: async (s: Session, vehicleId: string) =>
      (await json<{ record: VahanRecord | null }>(s, `/v1/compliance/vehicles/${encodeURIComponent(vehicleId)}/vahan`, 'POST')).record,
    verifyAuditLog: (s: Session) => json<ChainReport>(s, '/v1/compliance/audit'),
    complianceReport: (s: Session, month: string) => json<MonthlyReport>(s, `/v1/compliance/report?month=${encodeURIComponent(month)}`),
  };
}

export type Client = ReturnType<typeof createClient>;
