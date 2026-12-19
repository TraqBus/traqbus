// The school's own records (ADR 0018): the school, its drivers and conductors, and its students.
import { useEffect, useState } from 'react';
import { studentName } from '../../../packages/api-client/src/index.ts';
import { ops, type CrewMember, type Identity, type School, type Staff, type StaffKind, type Student, type StudentRecord, type Vehicle } from './api.ts';
import { Papers } from './Files.tsx';
import { useLang } from './lang.tsx';
import { PushSettings } from './PlanningPanels.tsx';
import { errorMsg, show, type Msg } from './messages.ts';
import { RecordForm, type Field } from './RecordForm.tsx';

type SchoolField = Exclude<keyof School, 'pushOff'>;
const SCHOOL: Field<SchoolField>[] = [
  { name: 'name', label: 'school.name', max: 120, required: true }, { name: 'address', label: 'school.address', max: 300 },
  { name: 'phone', label: 'school.phone', type: 'tel', max: 20 }, { name: 'emergencyPhone', label: 'school.emergencyPhone', type: 'tel', max: 20 },
  { name: 'sessionName', label: 'school.session', max: 40 }, { name: 'sessionStart', label: 'school.sessionStart', type: 'date' }, { name: 'sessionEnd', label: 'school.sessionEnd', type: 'date' },
];
export function SchoolPanel({ identity }: { identity: Identity }) {
  const { t } = useLang();
  const [school, setSchool] = useState<School | null>(null);
  const [error, setError] = useState<Msg | null>(null);
  useEffect(() => { ops.getSchool(identity).then(setSchool, e => setError(errorMsg(e))); }, [identity]);
  return <>
    <section aria-label={t('school.title')}>
      <h2>{t('school.title')}</h2>
      <p className="muted">{t('school.intro')}</p>
      {error && <p role="alert">{show(t, error)}</p>}
      {school ? <RecordForm<SchoolField> label={t('school.title')} fields={SCHOOL} value={school} save={async v => setSchool(await ops.saveSchool(identity, v))} /> : !error && <p>{t('status.loading')}</p>}
    </section>
    {school && <PushSettings identity={identity} school={school} onSaved={setSchool} />}
  </>;
}

const toForm = (s: Staff) => ({ ...s, phone: s.phone?.slice(3) ?? null, emergencyPhone: s.emergencyPhone?.slice(3) ?? null, active: s.active ? 'yes' : 'no' });
export function StaffPanel({ identity, failed, staff, vehicles, crew, onSaved }: { identity: Identity; failed: boolean; staff: Staff[] | null; vehicles: Vehicle[]; crew: CrewMember[]; onSaved: () => void }) {
  const { t } = useLang();
  const [open, setOpen] = useState<Staff | null>(null);
  const bus = (id: string | null) => vehicles.find(v => v.id === id)?.registration;
  const fields: Field<keyof ReturnType<typeof toForm>>[] = [
    { name: 'kind', label: 'staff.kind', options: [['driver', t('staff.driver')], ['conductor', t('staff.conductor')]] },
    { name: 'name', label: 'staff.name', max: 80, required: true }, { name: 'phone', label: 'staff.phone', type: 'tel', max: 16 },
    { name: 'emergencyName', label: 'staff.emergencyName', max: 80 }, { name: 'emergencyPhone', label: 'staff.emergencyPhone', type: 'tel', max: 16 },
    { name: 'vehicleId', label: 'staff.bus', options: [['', t('staff.noBus')], ...vehicles.map(v => [v.id, v.registration] as [string, string])] },
    { name: 'userId', label: 'staff.login', options: [['', t('staff.noLogin')], ...crew.map(c => [c.userId, c.name ?? c.userId] as [string, string])] },
    { name: 'active', label: 'staff.status', options: [['yes', t('staff.working')], ['no', t('staff.left')]] },
  ];
  return (
    <section aria-label={t('staff.title')}>
      <h2>{t('staff.title')}</h2>
      <p className="muted">{t('staff.intro')}</p>
      {!staff && (failed ? <p role="alert">{t('error.offline')}</p> : <p>{t('status.loading')}</p>)}
      {staff?.length === 0 && <p className="empty">{t('staff.none')}</p>}
      {staff && staff.length > 0 && (
        <ul className="rows">{staff.map(s => (
          <li key={s.id}><span className="row-main"><strong>{s.name}</strong> {t(`staff.${s.kind}`)} <small>{[s.phone, bus(s.vehicleId), !s.active && t('staff.left')].filter(Boolean).join(', ')}</small></span>
            <button type="button" aria-label={t('staff.editLabel', { name: s.name })} onClick={() => setOpen(s)}>{t('action.edit')}</button></li>
        ))}</ul>
      )}
      <button type="button" onClick={() => setOpen({ id: crypto.randomUUID(), kind: 'driver', name: '', phone: null, emergencyName: null, emergencyPhone: null, vehicleId: null, userId: null, active: true })}>{t('staff.add')}</button>
      {open && (
        <div key={open.id} className="editor">
          <RecordForm label={open.name || t('staff.add')} fields={fields} value={toForm(open)} onClose={() => setOpen(null)}
            save={async v => { setOpen(await ops.saveStaff(identity, { ...v, id: open.id, kind: v.kind as StaffKind, name: v.name ?? '', active: v.active === 'yes' })); onSaved(); }} />
          {staff?.some(s => s.id === open.id) && <Papers identity={identity} kind="staff" ownerId={open.id} name={open.name} />}
        </div>
      )}
    </section>
  );
}

const SHOW = 30;
export function StudentsPanel({ identity, students, onSaved }: { identity: Identity; students: Student[]; onSaved: () => void }) {
  const { t } = useLang();
  const [find, setFind] = useState('');
  const [open, setOpen] = useState<{ record: StudentRecord; isNew: boolean } | null>(null);
  const [error, setError] = useState<Msg | null>(null);
  const needle = find.trim().toLowerCase();
  const found = needle ? students.filter(s => [s.name, s.rosterNumber, s.class].some(v => v?.toLowerCase().includes(needle))) : students;
  const fields: Field<'name' | 'rosterNumber' | 'class' | 'phone1' | 'phone2'>[] = [
    { name: 'rosterNumber', label: 'students.roll', max: 40, required: true, readOnly: !open?.isNew }, { name: 'name', label: 'students.name', max: 100, required: true },
    { name: 'class', label: 'students.class', max: 20 }, { name: 'phone1', label: 'students.phone1', type: 'tel', max: 16 }, { name: 'phone2', label: 'students.phone2', type: 'tel', max: 16 },
  ];
  const edit = (s: Student) => { setError(null); ops.getStudent(identity, s.studentId).then(record => setOpen({ record, isNew: false }), e => setError(errorMsg(e))); };
  return (
    <section aria-label={t('students.title')} className="wide">
      <h2>{t('students.title')}</h2>
      <div className="board-tools">
        <label className="field">{t('students.find')} <input type="search" value={find} onChange={e => setFind(e.target.value)} /></label>
        <button type="button" onClick={() => setOpen({ isNew: true, record: { studentId: crypto.randomUUID(), rosterNumber: '', name: null, class: null, phones: [] } })}>{t('students.add')}</button>
      </div>
      {error && <p role="alert">{show(t, error)}</p>}
      {open && (
        <div key={open.record.studentId} className="editor">
          <RecordForm label={open.isNew ? t('students.add') : studentName(open.record) ?? open.record.rosterNumber} fields={fields} onClose={() => setOpen(null)}
            value={{ ...open.record, phone1: open.record.phones[0]?.slice(3), phone2: open.record.phones[1]?.slice(3) }}
            save={async v => { const record = await ops.saveStudent(identity, { studentId: open.record.studentId, rosterNumber: v.rosterNumber ?? '', name: v.name, class: v.class, phones: [v.phone1, v.phone2].filter(p => p !== null) }); setOpen({ record, isNew: false }); onSaved(); }}>
            <small>{t('students.phoneHint')}</small>
          </RecordForm>
        </div>
      )}
      {found.length === 0 && <p className="empty">{t('students.none')}</p>}
      <ul className="rows">{found.slice(0, SHOW).map(s => (
        <li key={s.studentId}><span className="row-main"><strong>{studentName(s) ?? t('students.noName')}</strong> <small>{t('student.roll', { roll: s.rosterNumber })}</small></span>
          <button type="button" aria-label={t('students.editLabel', { name: studentName(s) ?? s.rosterNumber })} onClick={() => edit(s)}>{t('action.edit')}</button></li>
      ))}</ul>
      {found.length > SHOW && <p className="muted">{t('students.more', { n: found.length - SHOW })}</p>}
    </section>
  );
}
