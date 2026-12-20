// What the school tells a parent, and what a parent tells the school (ADR 0018): messages, the
// child's route with its stops and phone numbers, and complaints.
import { useCallback, useEffect, useState } from 'react';
import { Linking, Pressable, StyleSheet, Text, View } from 'react-native';
import { ApiError, COMPLAINT_CATEGORIES, studentName, type ComplaintCategory, type PastTrip, type Student } from '../../../packages/api-client/src/index.ts';
import { errorMsg } from '../../../packages/api-client/src/present.ts';
import { schoolToday } from '../../../packages/api-client/src/service-date.ts';
import { locale, type Msg } from '../../../packages/i18n/src/index.ts';
import { api, guardianSession } from './api.ts';
import { useLang } from './lang.tsx';
import { PhotoField, type Photo } from './photo.tsx';
import { color, radius, space, type } from './theme.ts';
import { Button, Field, ui } from './ui.tsx';

type Who = { school: string; user: string };
const useTime = () => { const { lang } = useLang(); return (iso: string) => new Date(iso).toLocaleString(locale(lang), { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' }); };
// The parent of these sections remounts them to read again (pull to refresh, or a push).
function useLoad<T>(read: () => Promise<T>) {
  const [state, setState] = useState<{ data: T | null; failed: boolean }>({ data: null, failed: false });
  const load = useCallback(() => read().then(data => setState({ data, failed: false }), () => setState(s => ({ ...s, failed: true }))), []); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { void load(); }, [load]);
  return { ...state, load };
}
// A UUID without a crypto dependency: it only has to be unique, it is never a secret.
const newId = () => 'xxxxxxxx-xxxx-4xxx-8xxx-xxxxxxxxxxxx'.replace(/x/g, () => Math.floor(Math.random() * 16).toString(16));

export function Messages({ school, user }: Who) {
  const { t } = useLang();
  const time = useTime();
  const { data, failed } = useLoad(() => api.listAnnouncements(guardianSession(school, user)));
  const [all, setAll] = useState(false);
  return (
    <View style={styles.block}>
      <Text accessibilityRole="header" style={ui.title}>{t('message.title')}</Text>
      {failed && <Text style={styles.muted}>{t('message.failed')}</Text>}
      {data?.length === 0 && <Text style={styles.muted}>{t('message.none')}</Text>}
      {(all ? data : data?.slice(0, 3))?.map(a => (
        <View key={a.id} style={styles.card}>
          <Text style={[styles.strong, a.kind === 'emergency' && { color: color.danger }]}>{t(`message.${a.kind}`)}</Text>
          <Text style={styles.text}>{a.body}</Text>
          <Text style={styles.muted}>{time(a.createdAt)}</Text>
        </View>
      ))}
      {!all && data && data.length > 3 && <Button tone="quiet" label={t('message.older')} onPress={() => setAll(true)} />}
    </View>
  );
}

const useDate = () => { const { lang } = useLang(); return (day: string) => new Date(day.slice(0, 10) + 'T00:00:00').toLocaleDateString(locale(lang), { weekday: 'short', day: 'numeric', month: 'short' }); };

export function Transport({ school, user, student }: Who & { student: Student }) {
  const { t } = useLang();
  const date = useDate();
  const { data, failed } = useLoad(() => api.getTransport(guardianSession(school, user), student.studentId));
  const phones = [data?.school.phone && (['contact.office', data.school.phone] as const), data?.school.emergencyPhone && (['contact.emergency', data.school.emergencyPhone] as const)].filter(p => !!p);
  return (
    <View style={styles.block}>
      <Text accessibilityRole="header" style={ui.title}>{t('transport.title')}</Text>
      <Text style={styles.muted}>{studentName(student) ?? t('child.roll', { roll: student.rosterNumber })}</Text>
      {failed && <Text style={styles.muted}>{t('transport.failed')}</Text>}
      {data?.routes.length === 0 && <Text style={styles.muted}>{t('transport.none')}</Text>}
      {data?.routes.map(r => (
        <View key={r.routeId} style={styles.card}>
          <Text style={styles.strong}>{r.name}</Text>
          {r.stopId === null && <Text accessibilityLiveRegion="polite" style={ui.error}>{t('transport.noStop')}</Text>}
          {r.changes?.map((c, i) => <Text key={i} style={styles.strong}>{t('transport.change', { from: date(c.from), to: date(c.to), note: c.note })}</Text>)}
          {r.registration && <Text style={styles.muted}>{t('transport.usualBus', { bus: r.registration })}</Text>}
          {r.stops.map(s => (
            <Text key={s.id} style={[styles.text, s.id === r.stopId && { color: color.accent, fontWeight: '700' }]}>
              {s.time ?? t('transport.noTime')}  {s.name}{s.id === r.stopId ? ` (${t('transport.yourStop')})` : ''}{s.skipped ? ` (${t('transport.skipped')})` : ''}</Text>
          ))}
        </View>
      ))}
      {phones.map(([key, phone]) => <Button key={key} tone="quiet" label={t(key, { phone })} onPress={() => void Linking.openURL(`tel:${phone}`)} />)}
    </View>
  );
}

function Choice<T extends string>({ label, options, value, onChange }: { label: string; options: [T, string][]; value: T; onChange: (v: T) => void }) {
  return (
    <View style={{ gap: space(1) }}>
      <Text style={ui.label}>{label}</Text>
      <View accessibilityRole="radiogroup" accessibilityLabel={label} style={styles.chips}>{options.map(([v, text]) => (
        <Pressable key={v} accessibilityRole="radio" accessibilityState={{ selected: v === value }} onPress={() => onChange(v)} style={[styles.chip, v === value && styles.chipOn]}>
          <Text style={[styles.text, v === value && { color: color.accentText }]}>{text}</Text>
        </Pressable>
      ))}</View>
    </View>
  );
}

export function Complaints({ school, user, students }: Who & { students: Student[] }) {
  const { t } = useLang();
  const time = useTime();
  const { data, failed, load } = useLoad(() => api.listComplaints(guardianSession(school, user)));
  const [open, setOpen] = useState(false);
  const [id, setId] = useState(newId); // kept through a failed send, so a retry is the same complaint
  const [category, setCategory] = useState<ComplaintCategory>('late');
  const [studentId, setStudentId] = useState(students[0]?.studentId ?? '');
  const [body, setBody] = useState('');
  const [photo, setPhoto] = useState<Photo | null>(null);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<{ msg: Msg; bad: boolean } | null>(null);
  const send = async () => {
    setBusy(true); setNote(null);
    try {
      await api.sendComplaint(guardianSession(school, user), { id, category, body: body.trim(), ...(studentId ? { studentId } : {}) });
      // The complaint is in; a photo that fails does not undo it.
      const photoSent = !photo || await api.uploadFile(guardianSession(school, user), { ownerKind: 'complaint', ownerId: id, ...photo.file }).then(() => true, () => false);
      setBody(''); setPhoto(null); setId(newId()); setOpen(false);
      setNote({ msg: { key: photoSent ? 'complaint.sent' : 'complaint.photoFailed' }, bad: !photoSent });
      await load();
    } catch (e) {
      const before = e instanceof ApiError && e.status === 409; // an earlier version of this text did arrive
      if (before) { setId(newId()); void load(); }
      setNote({ msg: before ? { key: 'error.sentBefore' } : errorMsg(e), bad: true });
    } finally { setBusy(false); }
  };
  return (
    <View style={styles.block}>
      <Text accessibilityRole="header" style={ui.title}>{t('complaint.title')}</Text>
      {failed && <Text style={styles.muted}>{t('complaint.failed')}</Text>}
      {data?.map(c => (
        <View key={c.id} style={styles.card}>
          <Text style={styles.strong}>{t(`complaint.${c.category}`)}</Text>
          <Text style={styles.text}>{c.body}</Text>
          {c.response && <Text style={[styles.text, { color: color.accent }]}>{t('complaint.reply', { reply: c.response })}</Text>}
          <Text style={styles.muted}>{time(c.createdAt)}. {t(`complaint.status.${c.status}`)}</Text>
        </View>
      ))}
      {note && <Text accessibilityRole={note.bad ? 'alert' : undefined} accessibilityLiveRegion="polite" style={note.bad ? ui.error : styles.text}>{t(note.msg.key, note.msg.vars)}</Text>}
      {!open && <Button tone="quiet" label={t('complaint.new')} onPress={() => setOpen(true)} />}
      {open && (
        <View style={{ gap: space(1.5) }}>
          <Choice label={t('complaint.about')} options={COMPLAINT_CATEGORIES.map(c => [c, t(`complaint.${c}`)])} value={category} onChange={setCategory} />
          {students.length > 1 && <Choice label={t('complaint.child')} options={students.map(s => [s.studentId, studentName(s) ?? t('child.roll', { roll: s.rosterNumber })])} value={studentId} onChange={setStudentId} />}
          <Field label={t('complaint.body')} value={body} onChangeText={setBody} maxLength={1000} multiline />
          <PhotoField label={t('complaint.photo')} photo={photo} onChange={setPhoto} />
          <Button label={t('complaint.send')} busy={busy} disabled={!body.trim()} onPress={() => void send()} />
        </View>
      )}
    </View>
  );
}

// A parent tells the school their child will not ride today or on one of the next days.
export function NotRiding({ school, user, student }: Who & { student: Student }) {
  const { t } = useLang();
  const date = useDate();
  const { data, failed, load } = useLoad(() => api.listAbsences(guardianSession(school, user)));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<Msg | null>(null);
  const days = Array.from({ length: 7 }, (_, i) => schoolToday(new Date(Date.now() + i * 86_400_000)));
  const told = new Set(data?.filter(a => a.studentId === student.studentId).map(a => a.day));
  const toggle = async (day: string) => {
    if (busy) return;
    setBusy(true); setError(null);
    try { await api.setAbsence(guardianSession(school, user), { studentId: student.studentId, day, absent: !told.has(day) }); await load(); } catch (e) { setError(errorMsg(e)); } finally { setBusy(false); }
  };
  return (
    <View style={styles.block}>
      <Text accessibilityRole="header" style={ui.title}>{t('absence.title')}</Text>
      <Text style={styles.muted}>{studentName(student) ?? t('child.roll', { roll: student.rosterNumber })}</Text>
      <Text style={styles.muted}>{t('absence.hint')}</Text>
      {failed && <Button tone="quiet" label={t('absence.retry')} onPress={() => void load()} />}
      <View style={styles.chips}>{days.map(d => (
        <Pressable key={d} accessibilityRole="checkbox" accessibilityState={{ checked: told.has(d), busy, disabled: !data }} disabled={!data} onPress={() => void toggle(d)} style={[styles.chip, told.has(d) && styles.chipOn]}>
          <Text style={[styles.text, told.has(d) && { color: color.accentText }]}>{date(d)}</Text>
        </Pressable>
      ))}</View>
      {error && <Text accessibilityRole="alert" style={ui.error}>{t(error.key, error.vars)}</Text>}
    </View>
  );
}

export function Holidays({ school, user }: Who) {
  const { t } = useLang();
  const date = useDate();
  const { data } = useLoad(() => api.listHolidays(guardianSession(school, user)));
  if (!data?.length) return null;
  return (
    <View style={styles.block}>
      <Text accessibilityRole="header" style={ui.title}>{t('holiday.title')}</Text>
      <View style={styles.card}>{data.slice(0, 10).map(h => <Text key={h.day} style={styles.text}>{date(h.day)}: {h.name}</Text>)}</View>
    </View>
  );
}

export function History({ school, user, student }: Who & { student: Student }) {
  const { t, lang } = useLang();
  const date = useDate();
  const { data, failed } = useLoad(() => api.getHistory(guardianSession(school, user), student.studentId));
  const [open, setOpen] = useState(false);
  const at = (ms: number) => new Date(ms).toLocaleTimeString(locale(lang), { hour: 'numeric', minute: '2-digit' });
  const marks = (x: PastTrip) => x.status === 'cancelled' ? t('history.cancelled') : x.absent ? t('history.absent')
    : [x.boardedAt && t('history.boarded', { time: at(x.boardedAt) }), x.droppedAt && t('history.dropped', { time: at(x.droppedAt) })].filter(Boolean).join(', ') || t('history.unmarked');
  if (!open) return <Button tone="quiet" label={`${t('history.title')}: ${studentName(student) ?? t('child.roll', { roll: student.rosterNumber })}`} onPress={() => setOpen(true)} />;
  return (
    <View style={styles.card}>
      <Text accessibilityRole="header" style={styles.strong}>{t('history.title')}</Text>
      {failed && <Text style={styles.muted}>{t('history.failed')}</Text>}
      {data?.length === 0 && <Text style={styles.muted}>{t('history.none')}</Text>}
      {data?.map(x => <Text key={x.tripId} style={styles.text}>{date(x.date)}{x.routeName ? `, ${x.routeName}` : ''}: {marks(x)}</Text>)}
    </View>
  );
}

const styles = StyleSheet.create({
  block: { gap: space(1), marginTop: space(1) },
  card: { gap: 4, backgroundColor: color.surface, borderRadius: radius.lg, padding: space(2), borderWidth: 1, borderColor: color.line },
  strong: { color: color.text, fontSize: type.body, fontWeight: '700' },
  text: { color: color.text, fontSize: type.body },
  muted: { color: color.muted, fontSize: type.small },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: space(1) },
  chip: { minHeight: 44, justifyContent: 'center', paddingHorizontal: space(2), borderRadius: radius.pill, borderWidth: 1, borderColor: color.line, backgroundColor: color.surface },
  chipOn: { backgroundColor: color.accent, borderColor: color.accent },
});
