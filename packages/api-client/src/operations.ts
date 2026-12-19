// School operations (ADR 0018): school, staff and student records, files, messages, complaints,
// crew duty, bus issues, the live board and reports. The server's side is apps/api/src/school.
import type { Session, Student } from './index.ts';

export type School = { name: string | null; address: string | null; phone: string | null; emergencyPhone: string | null;
  sessionName: string | null; sessionStart: string | null; sessionEnd: string | null; pushOff?: OptionalPush[] };
// Parent pushes a school may turn off (ADR 0019). Cancelled, late and changed trips always tell parents.
export const OPTIONAL_PUSHES = ['trip_started', 'trip_ended', 'student_boarded', 'student_dropped', 'student_absent'] as const;
export type OptionalPush = typeof OPTIONAL_PUSHES[number];
export type SchoolContact = Pick<School, 'name' | 'phone' | 'emergencyPhone'>;
export type StaffKind = 'driver' | 'conductor';
export type Staff = { id: string; kind: StaffKind; name: string; phone: string | null; emergencyName: string | null; emergencyPhone: string | null;
  vehicleId: string | null; userId: string | null; active: boolean };
export type StudentRecord = Student & { phones: string[] };
export type FileOwner = 'vehicle' | 'staff' | 'complaint' | 'issue';
export type FileType = 'application/pdf' | 'image/jpeg' | 'image/png';
export type StoredFile = { id: string; label: string; contentType: FileType; size: number; uploadedAt: string };
export type FileRef = { id: string; label: string };
export type NewFile = { ownerKind: FileOwner; ownerId: string; label: string; contentType: FileType; data: string };
export const MESSAGE_KINDS = ['general', 'route_change', 'holiday', 'emergency'] as const;
export type MessageKind = typeof MESSAGE_KINDS[number];
export type MessageTarget = 'all' | 'route' | 'vehicle' | 'student';
export type Announcement = { id: string; kind: MessageKind; body: string; createdAt: string; sendAt?: string | null; target?: MessageTarget; targetLabel?: string | null; recipients?: number };
export const COMPLAINT_CATEGORIES = ['late', 'driving', 'behaviour', 'bus', 'app', 'stop_change', 'other'] as const;
export type ComplaintCategory = typeof COMPLAINT_CATEGORIES[number];
export type ComplaintStatus = 'open' | 'in_progress' | 'resolved';
export type Complaint = { id: string; category: ComplaintCategory; body: string; status: ComplaintStatus; response: string | null; createdAt: string;
  firstResponseAt: string | null; resolvedAt: string | null; studentId: string | null; studentName: string | null; rosterNumber: string | null; parent: string | null; files: FileRef[] };
export const ISSUE_CATEGORIES = ['breakdown', 'tyre', 'brakes', 'accident', 'other'] as const;
export type IssueCategory = typeof ISSUE_CATEGORIES[number];
export type Issue = { id: string; tripId: string; registration: string | null; routeName: string | null; reportedBy: string | null;
  category: IssueCategory; note: string | null; createdAt: string; resolvedAt: string | null; files: FileRef[] };
export type TimedStop = { id: string; name: string; time: string | null; lat: number; lng: number; skipped?: boolean };
export const VEHICLE_CHECKS = ['brakes', 'tyres', 'lights', 'doors', 'first_aid', 'extinguisher'] as const;
export type VehicleCheck = typeof VEHICLE_CHECKS[number];
// faults: what the crew found wrong today; empty when all was fine, null when not checked.
// notes: today's temporary changes. notRiding: children whose parents said they will not ride today.
export type Duty = { school: SchoolContact; checkedInAt: string | null; faults?: VehicleCheck[] | null;
  trips: { tripId: string; stops: TimedStop[]; notes?: string[]; notRiding?: string[] }[] };
export type RouteChange = { id: string; routeId: string; routeName: string; stopName: string | null; useStopName: string | null; from: string; to: string; note: string };
export type Holiday = { day: string; name: string };
export type Absence = { studentId: string; day: string; toldAt: string };
export type PastTrip = { tripId: string; date: string; routeName: string | null; registration: string | null; status: 'scheduled' | 'active' | 'completed' | 'cancelled';
  planned: string | null; boardedAt: number | null; droppedAt: number | null; absent: boolean };
export type Service = { id: string; vehicleId: string; dueOn: string; note: string; doneOn: string | null };
export type OfficeRole = 'admin' | 'transport' | 'viewer';
export type Office = { you: OfficeRole; plan: 'essential' | 'pro' | 'enterprise' | null; seats: number | null; people: { you: boolean; name: string | null; officeRole: OfficeRole }[] };
export type Campus = { schoolId: string; name: string; running: number; toStart: number; finished: number; openComplaints: number; openAlarms: number };
export type Transport = { school: SchoolContact; routes: { routeId: string; name: string; stopId: string | null; registration: string | null; stops: TimedStop[]; changes?: { note: string; from: string; to: string }[] }[] };
export type LiveBus = { tripId: string; routeName: string | null; registration: string | null; crewName: string | null; lat: number | null; lng: number | null; ageMs: number | null; fresh: boolean };
export type TripAlert = { id: string; tripId: string; kind: 'off_route' | 'long_stop' | 'overspeed'; value: number; lat: number; lng: number; openedAt: string; closedAt: string | null;
  routeName: string | null; registration: string | null };
export type Live = { buses: LiveBus[]; alerts: TripAlert[]; issues: Issue[]; onDuty: { userId: string; name: string; at: string; faults?: VehicleCheck[] | null }[] };
export const REPORT_KINDS = ['trips', 'routes', 'attendance', 'missed', 'delays', 'issues', 'complaints', 'complaintSummary', 'buses', 'crew'] as const;
// Whole lists, without dates.
export const EXPORT_KINDS = ['students', 'staff', 'fleet', 'stops'] as const;
export type ReportKind = typeof REPORT_KINDS[number] | typeof EXPORT_KINDS[number];
export type Report = { columns: string[]; rows: Record<string, string | number | null>[]; truncated: boolean };

type Json = <T>(session: Session, path: string, method?: 'GET' | 'POST' | 'PUT' | 'DELETE', body?: unknown) => Promise<T>;
const e = encodeURIComponent;

export const operations = (json: Json, blob: (s: Session, path: string) => Promise<Blob>) => ({
  getSchool: (s: Session) => json<School>(s, '/v1/school'),
  saveSchool: (s: Session, school: School | Required<Pick<School, 'pushOff'>>) => json<School>(s, '/v1/school', 'PUT', school),
  listStaff: async (s: Session) => (await json<{ staff: Staff[] }>(s, '/v1/staff')).staff,
  saveStaff: async (s: Session, { id, ...rest }: Staff) => (await json<{ staff: Staff }>(s, `/v1/staff/${e(id)}`, 'PUT', rest)).staff,
  getStudent: async (s: Session, id: string) => (await json<{ student: StudentRecord }>(s, `/v1/students/${e(id)}`)).student,
  saveStudent: async (s: Session, { studentId, ...rest }: StudentRecord) => (await json<{ student: StudentRecord }>(s, `/v1/students/${e(studentId)}`, 'PUT', rest)).student,
  listFiles: async (s: Session, kind: 'vehicle' | 'staff', ownerId: string) => (await json<{ files: StoredFile[] }>(s, `/v1/files?ownerKind=${kind}&ownerId=${e(ownerId)}`)).files,
  uploadFile: async (s: Session, file: NewFile) => (await json<{ file: StoredFile }>(s, '/v1/files', 'POST', file)).file,
  openFile: (s: Session, id: string) => blob(s, `/v1/files/${e(id)}`),
  deleteFile: (s: Session, id: string) => json<{ deleted: true }>(s, `/v1/files/${e(id)}`, 'DELETE'),
  listAnnouncements: async (s: Session) => (await json<{ announcements: Announcement[] }>(s, '/v1/announcements')).announcements,
  // Send the same id again after a failed request: the server sends a message once per id.
  sendAnnouncement: (s: Session, m: { id: string; kind: MessageKind; body: string; target: MessageTarget; targetId?: string; sendAt?: string }) =>
    json<{ id: string; recipients: number }>(s, '/v1/announcements', 'POST', m),
  // Only a message whose time has not come can be taken back.
  cancelAnnouncement: (s: Session, id: string) => json<{ deleted: true }>(s, `/v1/announcements/${e(id)}`, 'DELETE'),
  listRouteChanges: async (s: Session) => (await json<{ changes: RouteChange[] }>(s, '/v1/route-changes')).changes,
  addRouteChange: (s: Session, c: { id: string; routeId: string; stopId?: string; useStopId?: string; from: string; to: string; note: string }) =>
    json<{ change: RouteChange; recipients: number }>(s, '/v1/route-changes', 'POST', c),
  cancelRouteChange: (s: Session, id: string, messageId: string, note: string) => json<{ recipients: number }>(s, `/v1/route-changes/${e(id)}/cancel`, 'POST', { messageId, note }),
  listHolidays: async (s: Session) => (await json<{ holidays: Holiday[] }>(s, '/v1/holidays')).holidays,
  saveHoliday: (s: Session, h: Holiday) => json<Holiday>(s, `/v1/holidays/${h.day}`, 'PUT', { name: h.name }),
  deleteHoliday: (s: Session, day: string) => json<{ deleted: true }>(s, `/v1/holidays/${day}`, 'DELETE'),
  listAbsences: async (s: Session, day?: string) => (await json<{ absences: Absence[] }>(s, '/v1/absences' + (day ? `?day=${day}` : ''))).absences,
  setAbsence: (s: Session, a: { studentId: string; day: string; absent: boolean }) => json<{ absent: boolean }>(s, '/v1/absences', 'PUT', a),
  getHistory: async (s: Session, studentId: string) => (await json<{ trips: PastTrip[] }>(s, `/v1/history?studentId=${e(studentId)}`)).trips,
  listServices: async (s: Session) => (await json<{ services: Service[] }>(s, '/v1/services')).services,
  saveService: async (s: Session, { id, ...rest }: Service) => (await json<{ service: Service }>(s, `/v1/services/${e(id)}`, 'PUT', rest)).service,
  getOffice: (s: Session) => json<Office>(s, '/v1/office'),
  listCampuses: async (s: Session) => (await json<{ campuses: Campus[] }>(s, '/v1/campuses')).campuses,
  listComplaints: async (s: Session) => (await json<{ complaints: Complaint[] }>(s, '/v1/complaints')).complaints,
  sendComplaint: async (s: Session, c: { id: string; category: ComplaintCategory; body: string; studentId?: string }) =>
    (await json<{ complaint: Complaint }>(s, '/v1/complaints', 'POST', c)).complaint,
  answerComplaint: async (s: Session, id: string, answer: { status: ComplaintStatus; response: string | null }) =>
    (await json<{ complaint: Complaint }>(s, `/v1/complaints/${e(id)}`, 'PUT', answer)).complaint,
  getDuty: (s: Session) => json<Duty>(s, '/v1/duty'),
  checkIn: (s: Session, faults: VehicleCheck[]) => json<{ checkedInAt: string; faults: VehicleCheck[] | null }>(s, '/v1/duty', 'POST', { faults }),
  reportIssue: async (s: Session, issue: { id: string; tripId: string; category: IssueCategory; note?: string }) => (await json<{ issue: Issue }>(s, '/v1/issues', 'POST', issue)).issue,
  resolveIssue: (s: Session, id: string) => json<{ issue: Issue }>(s, `/v1/issues/${e(id)}/resolve`, 'POST'),
  // SOS from the trip's crew (ADR 0011, 0018). Position optional: the alarm never waits for GPS.
  raiseSos: async (s: Session, tripId: string, at?: { latitude: number; longitude: number } | null) =>
    (await json<{ incident: { id: string; presses: number } }>(s, '/v1/incidents', 'POST', { tripId, ...at })).incident,
  getLive: (s: Session) => json<Live>(s, '/v1/live'),
  getTransport: (s: Session, studentId: string) => json<Transport>(s, `/v1/transport?studentId=${e(studentId)}`),
  getReport: (s: Session, kind: ReportKind, from: string, to: string) => json<Report>(s, `/v1/reports/${kind}?from=${from}&to=${to}`),
});

// An SOS in a dead zone must not wait for the phone to give up: after 10 s the crew member is told to
// call instead. The request goes on, so a late answer still shows as sent.
export const SOS_WAIT_MS = 10_000;
export function watchSos(request: Promise<unknown>, show: (state: 'sent' | 'failed') => void) {
  let sent = false;
  const timer = setTimeout(() => { if (!sent) show('failed'); }, SOS_WAIT_MS);
  request.then(() => { sent = true; show('sent'); }, () => show('failed')).finally(() => clearTimeout(timer));
}

// Opens the stop in the phone's maps app.
export const directionsTo = (s: { lat: number; lng: number }) => `https://www.google.com/maps/dir/?api=1&destination=${s.lat},${s.lng}`;
