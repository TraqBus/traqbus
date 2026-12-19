// App binding for the shared client. Dev uses fixture headers (DEV is a build-time
// constant, so the fixture adapter is dropped from production bundles); production uses the
// OIDC bearer from the identity provider via setTokenSource().
import { createClient, type AuthAdapter, type Session } from '../../../packages/api-client/src/index.ts';
import { bearerAuth } from '../../../packages/api-client/src/bearer.ts';
import { fixtureAuth } from '../../../packages/api-client/src/fixture.ts';
import type { NewInvite } from '../../../packages/api-client/src/index.ts';
import type { ReasonCode } from '../../../packages/i18n/src/index.ts';

type TokenSource = () => Promise<string | null>;
let getToken: TokenSource = async () => null;
export function setTokenSource(source: TokenSource): void { getToken = source; }
const bearer = bearerAuth(() => getToken());
const auth: AuthAdapter = { headers: (s: Session) => (import.meta.env.DEV ? fixtureAuth : bearer).headers(s) };
const client = createClient({ baseUrl: import.meta.env.VITE_API_URL ?? '', auth });

export type { Plan, PublishResult, Role, TripRow, TripStatus } from '../../../packages/api-client/src/index.ts';
import type { Plan } from '../../../packages/api-client/src/index.ts';
export type Identity = Session;

export const publishTrip = (id: Identity, plan: Plan) => client.publishTrip(id, plan);
export const listTrips = (id: Identity, serviceDate: string) => client.listTrips(id, serviceDate);
export const repeatTrips = (id: Identity, serviceDate: string, preview = false, fromDate?: string) => client.repeatTrips(id, serviceDate, preview, fromDate);
export type { RepeatResult } from '../../../packages/api-client/src/index.ts';
export const listVehicles = (id: Identity) => client.listVehicles(id);
export const putVehicle = (id: Identity, vehicleId: string, registration: string, details?: VehicleDetails) => client.putVehicle(id, vehicleId, registration, details);
import type { VehicleDetails } from '../../../packages/api-client/src/index.ts';
// School operations (ADR 0018): records, files, messages, complaints, live board and reports.
export const ops = client;
export type * from '../../../packages/api-client/src/operations.ts';
export const addDevice = (id: Identity, vehicleId: string, deviceId: string, kind: DeviceKind) => client.addDevice(id, vehicleId, deviceId, kind);
export const revokeDevice = (id: Identity, vehicleId: string, deviceId: string) => client.revokeDevice(id, vehicleId, deviceId);
export type { DeviceKind, FleetDevice, Vehicle } from '../../../packages/api-client/src/index.ts';
import type { DeviceKind } from '../../../packages/api-client/src/index.ts';
export const listRoster = (id: Identity) => client.listRoster(id);
export const listAttendance = (id: Identity, tripId: string) => client.listAttendance(id, tripId);
export const listCrew = (id: Identity) => client.listCrew(id);
export const importRoster = (id: Identity, csv: string, apply: boolean, planHash?: string) => client.importRoster(id, csv, apply, planHash);
export const listRoutes = (id: Identity) => client.listRoutes(id);
export const putRoute = (id: Identity, routeId: string, edit: RouteEdit) => client.putRoute(id, routeId, edit);
export const deleteRoute = (id: Identity, routeId: string) => client.deleteRoute(id, routeId);
export const listAssignments = (id: Identity, routeId: string) => client.listAssignments(id, routeId);
export const putAssignments = (id: Identity, routeId: string, a: StopAssignment[]) => client.putAssignments(id, routeId, a);
export const assignStudent = (id: Identity, routeId: string, studentId: string, stopId: string) => client.assignStudent(id, routeId, studentId, stopId);
export const unassignStudent = (id: Identity, routeId: string, studentId: string) => client.unassignStudent(id, routeId, studentId);
export { ApiError } from '../../../packages/api-client/src/index.ts';
export type { CrewMember } from '../../../packages/api-client/src/index.ts';
export type { Route, RouteEdit, RouteStop, StopAssignment, Student } from '../../../packages/api-client/src/index.ts';
import type { RouteEdit, StopAssignment } from '../../../packages/api-client/src/index.ts';

export type { ImportReport, Membership } from '../../../packages/api-client/src/index.ts';
export const listIncidents = (id: Identity) => client.listIncidents(id);
export const acknowledgeIncident = (id: Identity, incidentId: string) => client.acknowledgeIncident(id, incidentId);
export const resolveIncident = (id: Identity, incidentId: string, resolution: Resolution, note?: string) => client.resolveIncident(id, incidentId, resolution, note);
export type { DelayedPanic, Incident, Resolution } from '../../../packages/api-client/src/index.ts';
export const listInvitations = (id: Identity) => client.listInvitations(id);
export const createInvitation = (id: Identity, invite: NewInvite) => client.createInvitation(id, invite);
export const bulkInvitations = (id: Identity, options?: { studentIds?: string[]; replacePending?: boolean }) => client.bulkInvitations(id, options);
export const revokeInvitation = (id: Identity, invitationId: string) => client.revokeInvitation(id, invitationId);
export const listMembers = (id: Identity) => client.listMembers(id);
export const removeMember = (id: Identity, userId: string, role: MemberRole, reason: string) => client.removeMember(id, userId, role, reason);
export const restoreMember = (id: Identity, userId: string, role: MemberRole) => client.restoreMember(id, userId, role);
export type { Member, MemberRole, OpenTrip, Removal } from '../../../packages/api-client/src/index.ts';
import type { MemberRole } from '../../../packages/api-client/src/index.ts';
export type { Invitation, IssuedInvite, NewInvite } from '../../../packages/api-client/src/index.ts';
import type { Resolution } from '../../../packages/api-client/src/index.ts';
// This app's memberships for the signed-in user (production identity; /v1/me ignores school).
export const loadMemberships = async () =>
  (await client.memberships({ school: '', user: '', role: 'dispatcher' })).filter(m => m.role === 'dispatcher');
// Trip exceptions (ADR 0015): cancel and change bus or crew before a trip starts; report a delay.
export const cancelTrip = (id: Identity, tripId: string, reason: string, reasonCode?: ReasonCode) => client.cancelTrip(id, tripId, reason, reasonCode);
export const endTripByOffice = (id: Identity, tripId: string, reason: string) => client.endTripByOffice(id, tripId, reason);
export const reportDelay = (id: Identity, tripId: string, minutes: number, note?: string) => client.reportDelay(id, tripId, minutes, note);
export const reassignTrip = (id: Identity, tripId: string, change: Reassignment) => client.reassignTrip(id, tripId, change);
export type { Reassignment } from '../../../packages/api-client/src/index.ts';
import type { Reassignment } from '../../../packages/api-client/src/index.ts';
// Compliance (ADR 0016).
export const listCompliance = (id: Identity) => client.listCompliance(id);
export const saveCompliance = (id: Identity, vehicleId: string, profile: ComplianceProfile) => client.saveCompliance(id, vehicleId, profile);
export const setSpeedLimit = (id: Identity, speedLimitKmh: number) => client.setSpeedLimit(id, speedLimitKmh);
export const vahanLookup = (id: Identity, vehicleId: string) => client.vahanLookup(id, vehicleId);
export const verifyAuditLog = (id: Identity) => client.verifyAuditLog(id);
export const complianceReport = (id: Identity, month: string) => client.complianceReport(id, month);
export type { ChainReport, MonthlyReport, ReportVehicle, VahanRecord } from '../../../packages/api-client/src/compliance.ts';
export type { ComplianceDocument, ComplianceProfile, DocumentKind, StaffRecord, VehicleProfile } from '../../../packages/api-client/src/compliance.ts';
import type { ComplianceProfile } from '../../../packages/api-client/src/compliance.ts';
