// What the school tells a parent, and what a parent tells the school (ADR 0018): messages, the
// child's route with its stops and phone numbers, and complaints. Each section loads by itself, so
// one that fails never hides the bus.
import { useCallback, useEffect, useState, type DependencyList } from 'react';
import { ApiError, COMPLAINT_CATEGORIES, studentName, type Announcement, type Complaint, type ComplaintCategory, type PastTrip, type Student } from '../../../packages/api-client/src/index.ts';
import { errorMsg } from '../../../packages/api-client/src/present.ts';
import { schoolToday } from '../../../packages/api-client/src/service-date.ts';
import { locale, type Msg } from '../../../packages/i18n/src/index.ts';
import { FILE_ACCEPT, readyFile } from '../../../packages/ui/file.ts';
import { as, ops, type Identity } from './api.ts';
import { useLang } from './lang.tsx';

const useTime = () => { const { lang } = useLang(); return (iso: string) => new Date(iso).toLocaleString(locale(lang), { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' }); };
function useLoad<T>(read: () => Promise<T>, deps: DependencyList) {
  const [state, setState] = useState<{ data: T | null; failed: boolean }>({ data: null, failed: false });
  const load = useCallback(() => read().then(data => setState({ data, failed: false }), () => setState(s => ({ ...s, failed: true }))), deps); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    void load();
    const again = () => { if (document.visibilityState === 'visible') void load(); };
    document.addEventListener('visibilitychange', again);
    return () => document.removeEventListener('visibilitychange', again);
  }, [load]);
  return { ...state, load };
}

export function Messages({ identity }: { identity: Identity }) {
  const { t } = useLang();
  const time = useTime();
  const { data, failed } = useLoad(() => ops.listAnnouncements(as(identity)), [identity.school, identity.user]);
  const row = (a: Announcement) => (
    <li key={a.id} style={{ marginBottom: 12 }}><strong style={{ color: a.kind === 'emergency' ? 'var(--bad)' : undefined }}>{t(`message.${a.kind}`)}</strong> <small>{time(a.createdAt)}</small>
      <div style={{ whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' }}>{a.body}</div></li>
  );
  return (
    <section aria-label={t('message.title')}>
      <h2>{t('message.title')}</h2>
      {failed && <p className="muted">{t('message.failed')}</p>}
      {data?.length === 0 && <p className="empty">{t('message.none')}</p>}
      {data && data.length > 0 && <ul style={{ listStyle: 'none', padding: 0, margin: 0 }}>{data.slice(0, 3).map(row)}</ul>}
      {data && data.length > 3 && <details><summary>{t('message.older')}</summary><ul style={{ listStyle: 'none', padding: 0 }}>{data.slice(3).map(row)}</ul></details>}
    </section>
  );
}

const useDate = () => { const { lang } = useLang(); return (day: string) => new Date(day.slice(0, 10) + 'T00:00:00').toLocaleDateString(locale(lang), { weekday: 'short', day: 'numeric', month: 'short' }); };

export function Transport({ identity, studentId }: { identity: Identity; studentId: string }) {
  const { t } = useLang();
  const date = useDate();
  const { data, failed } = useLoad(() => ops.getTransport(as(identity), studentId), [identity.school, identity.user, studentId]);
  return (
    <section aria-label={t('transport.title')}>
      <h2>{t('transport.title')}</h2>
      {failed && <p className="muted">{t('transport.failed')}</p>}
      {data?.routes.length === 0 && <p className="empty">{t('transport.none')}</p>}
      {data?.routes.map(r => (
        <div key={r.routeId}>
          <h3>{r.name}</h3>
          {r.stopId === null && <p role="status" style={{ color: 'var(--bad)', fontWeight: 700 }}>{t('transport.noStop')}</p>}
          {r.changes?.map((c, i) => <p key={i} style={{ whiteSpace: 'pre-wrap' }}><strong>{t('transport.change', { from: date(c.from), to: date(c.to), note: c.note })}</strong></p>)}
          {r.registration && <p className="muted">{t('transport.usualBus', { bus: r.registration })}</p>}
          <ol>{r.stops.map(s => (
            <li key={s.id} aria-current={s.id === r.stopId ? 'true' : undefined} style={{ fontWeight: s.id === r.stopId ? 700 : undefined }}>
              {s.name}, {s.time ?? t('transport.noTime')}{s.id === r.stopId && <> ({t('transport.yourStop')})</>}{s.skipped && <> ({t('transport.skipped')})</>}</li>
          ))}</ol>
        </div>
      ))}
      {data && (data.school.phone || data.school.emergencyPhone) && <><h3>{t('contact.title')}</h3>
        {data.school.phone && <p><a href={`tel:${data.school.phone}`}>{t('contact.office', { phone: data.school.phone })}</a></p>}
        {data.school.emergencyPhone && <p><a href={`tel:${data.school.emergencyPhone}`}>{t('contact.emergency', { phone: data.school.emergencyPhone })}</a></p>}</>}
    </section>
  );
}

export function Complaints({ identity, students }: { identity: Identity; students: Student[] }) {
  const { t } = useLang();
  const time = useTime();
  const { data, failed, load } = useLoad<Complaint[]>(() => ops.listComplaints(as(identity)), [identity.school, identity.user]);
  const [id, setId] = useState(() => crypto.randomUUID()); // kept through a failed send, so a retry is the same complaint
  const [category, setCategory] = useState<ComplaintCategory>('late');
  const [studentId, setStudentId] = useState('');
  const [body, setBody] = useState('');
  const [photo, setPhoto] = useState<File | null>(null);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<{ msg: Msg; bad: boolean } | null>(null);
  async function send() {
    if (busy) return;
    setBusy(true); setNote(null);
    try {
      const child = studentId || students[0]?.studentId;
      await ops.sendComplaint(as(identity), { id, category, body: body.trim(), ...(child ? { studentId: child } : {}) });
      let photoSent = true;
      if (photo) {
        try {
          const ready = await readyFile(photo);
          if (ready) await ops.uploadFile(as(identity), { ownerKind: 'complaint', ownerId: id, ...ready }); else photoSent = false;
        } catch { photoSent = false; }
      }
      setBody(''); setPhoto(null); setId(crypto.randomUUID());
      setNote({ msg: { key: photoSent ? 'complaint.sent' : 'complaint.photoFailed' }, bad: !photoSent });
      await load();
    } catch (e) {
      const before = e instanceof ApiError && e.status === 409; // an earlier version of this text did arrive
      if (before) { setId(crypto.randomUUID()); void load(); }
      setNote({ msg: before ? { key: 'error.sentBefore' } : errorMsg(e), bad: true });
    } finally { setBusy(false); }
  }
  return (
    <section aria-label={t('complaint.title')}>
      <h2>{t('complaint.title')}</h2>
      {failed && <p className="muted">{t('complaint.failed')}</p>}
      {data && data.length > 0 && <ul style={{ listStyle: 'none', padding: 0 }}>{data.map(c => (
        <li key={c.id} style={{ marginBottom: 12 }}><strong>{t(`complaint.${c.category}`)}</strong> <small>{time(c.createdAt)}. {t(`complaint.status.${c.status}`)}</small>
          <div style={{ whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' }}>{c.body}</div>
          {c.response && <p style={{ whiteSpace: 'pre-wrap' }}><strong>{t('complaint.reply', { reply: c.response })}</strong></p>}</li>
      ))}</ul>}
      <details>
        <summary>{t('complaint.new')}</summary>
        <form onSubmit={e => { e.preventDefault(); void send(); }}>
          <label>{t('complaint.about')} <select value={category} onChange={e => setCategory(e.target.value as ComplaintCategory)}>{COMPLAINT_CATEGORIES.map(c => <option key={c} value={c}>{t(`complaint.${c}`)}</option>)}</select></label>
          {students.length > 1 && <label>{t('complaint.child')} <select value={studentId || students[0].studentId} onChange={e => setStudentId(e.target.value)}>{students.map(s => <option key={s.studentId} value={s.studentId}>{studentName(s) ?? t('child.roll', { roll: s.rosterNumber })}</option>)}</select></label>}
          <label style={{ flexBasis: '100%' }}>{t('complaint.body')} <textarea value={body} required maxLength={1000} rows={4} onChange={e => setBody(e.target.value)} /></label>
          <label>{t('complaint.photo')} <input key={id} type="file" accept={FILE_ACCEPT.replace('application/pdf,', '')} onChange={e => setPhoto(e.target.files?.[0] ?? null)} /></label>
          <button type="submit" disabled={busy || !body.trim()}>{t(busy ? 'complaint.sending' : 'complaint.send')}</button>
        </form>
      </details>
      {note && <p role={note.bad ? 'alert' : 'status'}>{t(note.msg.key, note.msg.vars)}</p>}
    </section>
  );
}

// A parent tells the school their child will not ride on a day, and can take it back.
export function NotRiding({ identity, studentId }: { identity: Identity; studentId: string }) {
  const { t } = useLang();
  const date = useDate();
  const { data, failed, load } = useLoad(() => ops.listAbsences(as(identity)), [identity.school, identity.user]);
  const [day, setDay] = useState(schoolToday);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<Msg | null>(null);
  const set = async (on: string, absent: boolean) => {
    if (busy) return;
    setBusy(true); setError(null);
    try { await ops.setAbsence(as(identity), { studentId, day: on, absent }); await load(); } catch (e) { setError(errorMsg(e)); } finally { setBusy(false); }
  };
  return (
    <section aria-label={t('absence.title')}>
      <h2>{t('absence.title')}</h2>
      <p className="muted">{t('absence.hint')}</p>
      {failed && <p role="alert">{t('absence.failed')}</p>}
      {data?.filter(a => a.studentId === studentId).map(a => <p key={a.day} role="status">{t('absence.told', { date: date(a.day) })} <button type="button" disabled={busy} onClick={() => void set(a.day, false)}>{t('absence.undo')}</button></p>)}
      <form onSubmit={e => { e.preventDefault(); void set(day, true); }}>
        <label>{t('absence.day')} <input type="date" required min={schoolToday()} value={day} onChange={e => setDay(e.target.value)} /></label>
        <button type="submit" disabled={busy}>{t('absence.send')}</button>
      </form>
      {error && <p role="alert">{t(error.key, error.vars)}</p>}
    </section>
  );
}

export function Holidays({ identity }: { identity: Identity }) {
  const { t } = useLang();
  const date = useDate();
  const { data } = useLoad(() => ops.listHolidays(as(identity)), [identity.school, identity.user]);
  if (!data?.length) return null;
  return <section aria-label={t('holiday.title')}><h2>{t('holiday.title')}</h2><ul>{data.slice(0, 10).map(h => <li key={h.day}>{date(h.day)}: {h.name}</li>)}</ul></section>;
}

export function History({ identity, studentId }: { identity: Identity; studentId: string }) {
  const { t, lang } = useLang();
  const date = useDate();
  const { data, failed } = useLoad(() => ops.getHistory(as(identity), studentId), [identity.school, identity.user, studentId]);
  const at = (ms: number) => new Date(ms).toLocaleTimeString(locale(lang), { hour: 'numeric', minute: '2-digit' });
  const marks = (x: PastTrip) => x.status === 'cancelled' ? t('history.cancelled') : x.absent ? t('history.absent')
    : [x.boardedAt && t('history.boarded', { time: at(x.boardedAt) }), x.droppedAt && t('history.dropped', { time: at(x.droppedAt) })].filter(Boolean).join(', ') || t('history.unmarked');
  return (
    <section aria-label={t('history.title')}>
      <details>
        <summary>{t('history.title')}</summary>
        {failed && <p className="muted">{t('history.failed')}</p>}
        {data?.length === 0 && <p className="empty">{t('history.none')}</p>}
        <ul style={{ listStyle: 'none', padding: 0 }}>{data?.map(x => <li key={x.tripId} style={{ marginBottom: 8 }}><strong>{date(x.date)}</strong>{x.routeName && <>, {x.routeName}</>}<br />{marks(x)}</li>)}</ul>
      </details>
    </section>
  );
}
