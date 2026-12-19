// School operations (ADR 0018): school, staff and student records, files, messages, complaints,
// crew duty, bus issues, the live board and reports. The server's side is apps/api/src/school.
import type { Session, Student } from './index.ts';

export type School = { name: string | null; address: string | null; phone: string | null; emergencyPhone: string | null;
  sessionName: string | null; sessionStart: string | null; sessionEnd: string | null };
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
export const MESSAGE_KINDS = ['general', 'route_change', 'emergency'] as const;
export type MessageKind = typeof MESSAGE_KINDS[number];
export type MessageTarget = 'all' | 'route' | 'vehicle' | 'student';
export type Announcement = { id: string; kind: MessageKind; body: string; createdAt: string; target?: MessageTarget; targetLabel?: string | null; recipients?: number };
export const COMPLAINT_CATEGORIES = ['late', 'driving', 'behaviour', 'bus', 'app', 'other'] as const;
export type ComplaintCategory = typeof COMPLAINT_CATEGORIES[number];
export type ComplaintStatus = 'open' | 'in_progress' | 'resolved';
export type Complaint = { id: string; category: ComplaintCategory; body: string; status: ComplaintStatus; response: string | null; createdAt: string;
  firstResponseAt: string | null; resolvedAt: string | null; studentId: string | null; studentName: string | null; rosterNumber: string | null; files: FileRef[] };
export const ISSUE_CATEGORIES = ['breakdown', 'tyre', 'brakes', 'accident', 'other'] as const;
export type IssueCategory = typeof ISSUE_CATEGORIES[number];
export type Issue = { id: string; tripId: string; registration: string | null; routeName: string | null; reportedBy: string | null;
  category: IssueCategory; note: string | null; createdAt: string; resolvedAt: string | null; files: FileRef[] };
export type TimedStop = { id: string; name: string; time: string | null; lat: number; lng: number };
export type Duty = { school: SchoolContact; checkedInAt: string | null; trips: { tripId: string; stops: TimedStop[] }[] };
export type Transport = { school: SchoolContact; routes: { routeId: string; name: string; stopId: string; registration: string | null; stops: TimedStop[] }[] };
export type LiveBus = { tripId: string; routeName: string | null; registration: string | null; crewName: string | null; lat: number | null; lng: number | null; ageMs: number | null; fresh: boolean };
export type TripAlert = { id: string; tripId: string; kind: 'off_route' | 'long_stop' | 'overspeed'; value: number; lat: number; lng: number; openedAt: string; closedAt: string | null;
  routeName: string | null; registration: string | null };
export type Live = { buses: LiveBus[]; alerts: TripAlert[]; issues: Issue[]; onDuty: { userId: string; name: string; at: string }[] };
export const REPORT_KINDS = ['trips', 'routes', 'attendance', 'missed', 'delays', 'issues', 'complaints'] as const;
export type ReportKind = typeof REPORT_KINDS[number];
export type Report = { columns: string[]; rows: Record<string, string | number | null>[]; truncated: boolean };

type Json = <T>(session: Session, path: string, method?: 'GET' | 'POST' | 'PUT' | 'DELETE', body?: unknown) => Promise<T>;
const e = encodeURIComponent;

export const operations = (json: Json, blob: (s: Session, path: string) => Promise<Blob>) => ({
  getSchool: (s: Session) => json<School>(s, '/v1/school'),
  saveSchool: (s: Session, school: School) => json<School>(s, '/v1/school', 'PUT', school),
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
  sendAnnouncement: (s: Session, m: { id: string; kind: MessageKind; body: string; target: MessageTarget; targetId?: string }) =>
    json<{ id: string; recipients: number }>(s, '/v1/announcements', 'POST', m),
  listComplaints: async (s: Session) => (await json<{ complaints: Complaint[] }>(s, '/v1/complaints')).complaints,
  sendComplaint: async (s: Session, c: { id: string; category: ComplaintCategory; body: string; studentId?: string }) =>
    (await json<{ complaint: Complaint }>(s, '/v1/complaints', 'POST', c)).complaint,
  answerComplaint: async (s: Session, id: string, answer: { status: ComplaintStatus; response: string | null }) =>
    (await json<{ complaint: Complaint }>(s, `/v1/complaints/${e(id)}`, 'PUT', answer)).complaint,
  getDuty: (s: Session) => json<Duty>(s, '/v1/duty'),
  checkIn: (s: Session) => json<{ checkedInAt: string }>(s, '/v1/duty', 'POST'),
  reportIssue: async (s: Session, issue: { id: string; tripId: string; category: IssueCategory; note?: string }) => (await json<{ issue: Issue }>(s, '/v1/issues', 'POST', issue)).issue,
  resolveIssue: (s: Session, id: string) => json<{ issue: Issue }>(s, `/v1/issues/${e(id)}/resolve`, 'POST'),
  // SOS from the trip's crew (ADR 0011, 0018). Position optional: the alarm never waits for GPS.
  raiseSos: async (s: Session, tripId: string, at?: { latitude: number; longitude: number } | null) =>
    (await json<{ incident: { id: string; presses: number } }>(s, '/v1/incidents', 'POST', { tripId, ...at })).incident,
  getLive: (s: Session) => json<Live>(s, '/v1/live'),
  getTransport: (s: Session, studentId: string) => json<Transport>(s, `/v1/transport?studentId=${e(studentId)}`),
  getReport: (s: Session, kind: ReportKind, from: string, to: string) => json<Report>(s, `/v1/reports/${kind}?from=${from}&to=${to}`),
});
