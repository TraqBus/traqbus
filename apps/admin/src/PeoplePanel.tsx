// People with access to the school, and removing it (.engineering/releases/remove-access.md).
// Removing asks for a reason, then a confirm step. The server cancels invites the person could use
// to come back and reports crew trips that still need other crew.
import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { locale } from '../../../packages/i18n/src/index.ts';
import { listMembers, removeMember, type Identity, type Member } from './api.ts';
import { useLang } from './lang.tsx';
import { errorMsg, msg, show, type Msg } from './messages.ts';

const SHOW = 200;
type Step = { member: Member; confirm: boolean };

export function PeoplePanel({ identity }: { identity: Identity }) {
  const { t, lang } = useLang();
  const [members, setMembers] = useState<Member[] | null>(null);
  const [loadFailed, setLoadFailed] = useState(false);
  const [filter, setFilter] = useState('');
  const [step, setStep] = useState<Step | null>(null);
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [notes, setNotes] = useState<Msg[]>([]);
  const [error, setError] = useState<Msg | null>(null);

  const load = useCallback(async () => {
    try {
      setMembers(await listMembers(identity));
      setLoadFailed(false);
    } catch {
      setLoadFailed(true);
    }
  }, [identity]);
  useEffect(() => { void load(); }, [load]);

  const name = (m: Member) => m.name ?? m.phones[0] ?? t('people.unnamed');
  const who = (m: Member) => (m.you ? t('people.you', { who: name(m) }) : name(m));
  const date = (iso: string) => new Date(iso).toLocaleDateString(locale(lang), { day: 'numeric', month: 'short', year: 'numeric' });

  function start(member: Member) {
    setStep({ member, confirm: false });
    setReason('');
    setError(null);
    setNotes([]);
  }
  const next = (e: FormEvent) => { e.preventDefault(); if (step && reason.trim()) setStep({ ...step, confirm: true }); };

  async function confirm() {
    if (!step || busy) return;
    setBusy(true);
    setError(null);
    try {
      const m = step.member;
      const result = await removeMember(identity, m.userId, m.role, reason.trim());
      const done: Msg[] = [msg(result.removed ? 'people.done' : 'people.done.already', { who: name(m) })];
      if (result.cancelledInvitations) done.push(msg('people.done.invites', { n: result.cancelledInvitations }));
      if (result.openTrips.length) done.push(msg('people.done.trips', { n: result.openTrips.length }));
      setNotes(done);
      setStep(null);
      await load();
    } catch (e) {
      setError(errorMsg(e));
    } finally {
      setBusy(false);
    }
  }

  const needle = filter.trim().toLowerCase();
  const matching = (members ?? []).filter(m => !needle
    || [m.name, ...m.phones, ...m.rosterNumbers].some(v => v?.toLowerCase().includes(needle)));
  const shown = matching.slice(0, SHOW);

  return (
    <section aria-label={t('people.title')} style={{ marginTop: 32 }}>
      <h2>{t('people.title')}</h2>
      <p style={{ color: '#6b7280', marginTop: 0 }}>{t('people.help')}</p>
      {notes.length > 0 && <p role="status">{notes.map(n => show(t, n)).join(' ')}</p>}
      {step && (
        <div style={{ border: '2px solid #b91c1c', borderRadius: 8, padding: 12, margin: '12px 0' }}>
          {!step.confirm ? (
            <form onSubmit={next} aria-label={t('people.remove.for', { who: name(step.member) })}>
              <p style={{ marginTop: 0, fontWeight: 600 }}>{t('people.remove.for', { who: name(step.member) })}</p>
              <label>{t('people.reason')} <input value={reason} maxLength={200} onChange={e => setReason(e.target.value)} required /></label>{' '}
              <button type="submit" disabled={!reason.trim()}>{t('people.next')}</button>{' '}
              <button type="button" onClick={() => setStep(null)}>{t('people.back')}</button>
            </form>
          ) : (
            <div role="alertdialog" aria-label={t('people.remove.for', { who: name(step.member) })}>
              <p style={{ marginTop: 0 }}>{t('people.confirm', { who: name(step.member), role: t(`people.role.${step.member.role}`) })}</p>
              {step.member.role === 'dispatcher' && <p style={{ color: '#92400e' }}>{t('people.confirm.staff')}</p>}
              <button type="button" onClick={() => void confirm()} disabled={busy}>{t(busy ? 'people.working' : 'people.yes')}</button>{' '}
              <button type="button" onClick={() => setStep({ ...step, confirm: false })} disabled={busy}>{t('people.back')}</button>
            </div>
          )}
          {error && <p role="alert" style={{ color: '#b91c1c' }}>{show(t, error)}</p>}
        </div>
      )}
      {loadFailed && <p role="alert" style={{ color: '#b91c1c' }}>{t('people.loadFailed')}</p>}
      {members && members.length === 0 && <p>{t('people.empty')}</p>}
      {members && members.length > 0 && <>
        <label>{t('people.search')} <input type="search" value={filter} onChange={e => setFilter(e.target.value)} /></label>
        {matching.length > shown.length && <p role="status">{t('people.showing', { shown: shown.length, total: matching.length })}</p>}
        <table>
          <thead><tr><th>{t('people.col.who')}</th><th>{t('people.col.role')}</th><th>{t('people.col.details')}</th><th>{t('people.col.status')}</th><th /></tr></thead>
          <tbody>
            {shown.map(m => (
              <tr key={`${m.userId}/${m.role}`}>
                <td>{who(m)}{m.name && m.phones.length > 0 ? ` (${m.phones.join(', ')})` : ''}</td>
                <td>{t(`people.role.${m.role}`)}</td>
                <td>{m.rosterNumbers.join(', ')}</td>
                <td>{m.status === 'active' ? t('people.status.active')
                  : <span title={m.removeReason ?? undefined}>{t('people.status.removed', { date: m.removedAt ? date(m.removedAt) : '' })}{m.removeReason ? `: ${m.removeReason}` : ''}</span>}</td>
                <td>
                  {m.status === 'active' && !m.you && (
                    <button type="button" aria-label={t('people.remove.for', { who: name(m) })} disabled={busy} onClick={() => start(m)}>{t('people.remove')}</button>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </>}
    </section>
  );
}
