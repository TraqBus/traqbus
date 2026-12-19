// Messages to parents, and complaints from them (ADR 0018).
import { useCallback, useEffect, useState } from 'react';
import { ApiError, MESSAGE_KINDS, studentName } from '../../../packages/api-client/src/index.ts';
import { locale } from '../../../packages/i18n/src/index.ts';
import { ops, type Announcement, type Complaint, type ComplaintStatus, type Identity, type MessageKind, type MessageTarget, type Route, type Student, type Vehicle } from './api.ts';
import { FileLinks } from './Files.tsx';
import { useLang } from './lang.tsx';
import { errorMsg, msg, show, type Msg } from './messages.ts';

const TARGETS: MessageTarget[] = ['all', 'route', 'vehicle', 'student'];
const useTime = () => { const { lang } = useLang(); return (iso: string) => new Date(iso).toLocaleString(locale(lang), { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Kolkata' }); };

export function AnnouncementsPanel({ identity, routes, vehicles, students }: { identity: Identity; routes: Route[]; vehicles: Vehicle[]; students: Student[] }) {
  const { t } = useLang();
  const time = useTime();
  const [sent, setSent] = useState<Announcement[] | null>(null);
  const [id, setId] = useState(() => crypto.randomUUID()); // kept through a failed send, so a retry is the same message
  const [kind, setKind] = useState<MessageKind>('general');
  const [target, setTarget] = useState<MessageTarget>('all');
  const [targetId, setTargetId] = useState('');
  const [body, setBody] = useState('');
  const [sendAt, setSendAt] = useState(''); // the school's clock; empty: now
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<Msg | null>(null);
  const [error, setError] = useState<Msg | null>(null);
  const load = useCallback(() => ops.listAnnouncements(identity).then(setSent, e => setError(errorMsg(e))), [identity]);
  useEffect(() => { void load(); }, [load]);
  const options: [string, string][] = target === 'route' ? routes.map(r => [r.id, r.name]) : target === 'vehicle' ? vehicles.map(v => [v.id, v.registration])
    : target === 'student' ? students.map(s => [s.studentId, studentName(s) ?? t('student.roll', { roll: s.rosterNumber })]) : [];
  const to = target === 'all' ? t('message.target.all') : options.find(([v]) => v === targetId)?.[1] ?? '';
  async function send() {
    if (busy || !window.confirm(t('message.confirm', { to }))) return;
    setBusy(true); setError(null); setNote(null);
    try {
      const { recipients } = await ops.sendAnnouncement(identity, { id, kind, body: body.trim(), target, ...(target === 'all' ? {} : { targetId }), ...(sendAt ? { sendAt: new Date(sendAt + ':00+05:30').toISOString() } : {}) });
      setNote(msg(sendAt ? 'message.scheduled' : 'message.sent', { n: recipients }));
      setBody(''); setSendAt(''); setId(crypto.randomUUID());
      await load();
    } catch (e) {
      const before = e instanceof ApiError && e.status === 409; // an earlier version of this text did go out
      if (before) { setId(crypto.randomUUID()); await load(); }
      setError(before ? msg('message.sentBefore') : errorMsg(e));
    } finally { setBusy(false); }
  }
  return (
    <section aria-label={t('message.title')}>
      <h2>{t('message.title')}</h2>
      <form onSubmit={e => { e.preventDefault(); void send(); }}>
        <label>{t('message.kind')} <select value={kind} onChange={e => setKind(e.target.value as MessageKind)}>{MESSAGE_KINDS.map(k => <option key={k} value={k}>{t(`message.kind.${k}`)}</option>)}</select></label>
        <label>{t('message.to')} <select value={target} onChange={e => { setTarget(e.target.value as MessageTarget); setTargetId(''); }}>{TARGETS.map(x => <option key={x} value={x}>{t(`message.target.${x}`)}</option>)}</select></label>
        {target !== 'all' && <label>{t(`message.target.${target}`)} <select value={targetId} required onChange={e => setTargetId(e.target.value)}><option value="">{t('panic.choose')}</option>{options.map(([v, text]) => <option key={v} value={v}>{text}</option>)}</select></label>}
        <label className="full">{t('message.body')} <textarea value={body} required maxLength={500} rows={3} onChange={e => setBody(e.target.value)} /></label>
        <label>{t('message.when')} <input type="datetime-local" value={sendAt} onChange={e => setSendAt(e.target.value)} /></label>
        <button type="submit" disabled={busy || !body.trim()}>{t(busy ? 'message.sending' : 'message.send')}</button>
      </form>
      <small>{t('message.hint')}</small>
      <p role="status" className="done-note">{show(t, note)}</p>
      {error && <p role="alert">{show(t, error)}</p>}
      {!sent && !error && <p>{t('status.loading')}</p>}
      {sent && sent.length > 0 && <><h3>{t('message.recent')}</h3>
        <ul className="rows">{sent.map(a => (
          <li key={a.id}><span className="row-main"><strong>{t(`message.kind.${a.kind}`)}</strong> <span className="long">{a.body}</span>
            <br /><small>{t('message.line', { to: a.targetLabel ?? t('message.target.all'), n: a.recipients ?? 0, time: time(a.sendAt ?? a.createdAt) })}</small></span>
            {a.sendAt && new Date(a.sendAt) > new Date() && <><span className="badge info">{t('message.waiting', { time: time(a.sendAt) })}</span>
              <button type="button" onClick={() => { setError(null); ops.cancelAnnouncement(identity, a.id).catch(e => setError(errorMsg(e))).finally(() => void load()); }}>{t('message.takeBack')}</button></>}</li>
        ))}</ul></>}
    </section>
  );
}

export function ComplaintsPanel({ identity }: { identity: Identity }) {
  const { t } = useLang();
  const [list, setList] = useState<Complaint[] | null>(null);
  const [error, setError] = useState<Msg | null>(null);
  useEffect(() => { ops.listComplaints(identity).then(setList, e => setError(errorMsg(e))); }, [identity]);
  const put = (c: Complaint) => setList(all => all?.map(x => (x.id === c.id ? c : x)) ?? null);
  const open = list?.filter(c => c.status !== 'resolved') ?? [], closed = list?.filter(c => c.status === 'resolved') ?? [];
  return (
    <section aria-label={t('complaint.title')}>
      <h2>{t('complaint.title')}</h2>
      {error && <p role="alert">{show(t, error)}</p>}
      {!list && !error && <p>{t('status.loading')}</p>}
      {list && open.length === 0 && <p className="empty">{t('complaint.none')}</p>}
      {open.map(c => <ComplaintRow key={c.id} identity={identity} complaint={c} onSaved={put} />)}
      {closed.length > 0 && <details><summary>{t('complaint.closed', { n: closed.length })}</summary>{closed.map(c => <ComplaintRow key={c.id} identity={identity} complaint={c} onSaved={put} />)}</details>}
    </section>
  );
}

function ComplaintRow({ identity, complaint: c, onSaved }: { identity: Identity; complaint: Complaint; onSaved: (c: Complaint) => void }) {
  const { t } = useLang();
  const time = useTime();
  const [status, setStatus] = useState<ComplaintStatus>(c.status);
  const [response, setResponse] = useState(c.response ?? '');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<Msg | null>(null);
  const waited = c.firstResponseAt ? 0 : Math.floor((Date.now() - Date.parse(c.createdAt)) / 86_400_000); // days with no reply
  async function save() {
    setBusy(true); setError(null);
    try { onSaved(await ops.answerComplaint(identity, c.id, { status, response: response.trim() || null })); } catch (e) { setError(errorMsg(e)); } finally { setBusy(false); }
  }
  return (
    <article className="bus-row" aria-label={t(`category.${c.category}`)}>
      <h3>{t(`category.${c.category}`)} <small>{[c.rosterNumber && (studentName({ name: c.studentName }) ?? t('student.roll', { roll: c.rosterNumber })), c.parent, time(c.createdAt)].filter(Boolean).join(', ')}</small>
        {waited >= 2 && <> <span className="badge warn">{t('complaint.overdue', { n: waited })}</span></>}</h3>
      <p className="long">{c.body}</p>
      <FileLinks identity={identity} files={c.files} />
      <form onSubmit={e => { e.preventDefault(); void save(); }}>
        <label className="full">{t('complaint.reply')} <textarea value={response} maxLength={1000} rows={2} onChange={e => setResponse(e.target.value)} /></label>
        <label>{t('complaint.status')} <select value={status} onChange={e => setStatus(e.target.value as ComplaintStatus)}>{(['open', 'in_progress', 'resolved'] as const).map(s => <option key={s} value={s}>{t(`complaint.${s}`)}</option>)}</select></label>
        <button type="submit" disabled={busy || (status === c.status && response.trim() === (c.response ?? ''))}>{t(busy ? 'status.saving' : 'action.save')}</button>
      </form>
      {error && <p role="alert">{show(t, error)}</p>}
    </article>
  );
}
