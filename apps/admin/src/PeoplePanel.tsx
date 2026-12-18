// People with access to the school, and removing it (.engineering/releases/remove-access.md).
// The office removes parents and crew; staff are removed by Traqbus support. Removing asks for a
// reason, then a confirm step that shows who this is (a parent's phones and children, a crew
// member's open trips) and asks again when a trip is running. A removal can be undone for a day.
import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { locale } from '../../../packages/i18n/src/index.ts';
import { listMembers, removeMember, restoreMember, type Identity, type Member } from './api.ts';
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
  const [runningAck, setRunningAck] = useState(false);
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
    setRunningAck(false);
    setError(null);
    setNotes([]);
  }
  const next = (e: FormEvent) => { e.preventDefault(); if (step && reason.trim()) setStep({ ...step, confirm: true }); };

  async function run(work: () => Promise<Msg[]>, onError: (m: Msg) => void) {
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      setNotes(await work());
      await load();
    } catch (e) {
      onError(errorMsg(e));
    } finally {
      setBusy(false);
    }
  }
  const confirm = (m: Member) => run(async () => {
    const result = await removeMember(identity, m.userId, m.role, reason.trim());
    setStep(null);
    const done = [msg(result.removed ? 'people.done' : 'people.done.already', { who: name(m) })];
    if (result.cancelledInvitations) done.push(msg('people.done.invites', { n: result.cancelledInvitations }));
    return done;
  }, setError);
  // Undo brings back old push tokens, so the confirm says not to use it for a lost phone.
  const undo = (m: Member) => window.confirm(t('people.restore.confirm', { who: name(m) })) && run(async () => {
    const result = await restoreMember(identity, m.userId, m.role);
    return [msg(result.restored ? 'people.restored' : 'people.restored.already', { who: name(m) })];
  }, e => setNotes([e]));

  const needle = filter.trim().toLowerCase();
  const matching = (members ?? []).filter(m => !needle
    || [m.name, ...m.phones, ...m.rosterNumbers].some(v => v?.toLowerCase().includes(needle)));
  const shown = matching.slice(0, SHOW);
  const target = step?.member;
  const running = !!target?.openTrips.some(x => x.status === 'active');

  return (
    <section aria-label={t('people.title')} style={{ marginTop: 32 }}>
      <h2>{t('people.title')}</h2>
      <p style={{ color: 'var(--muted)', marginTop: 0 }}>{t('people.help')}</p>
      {notes.length > 0 && <p role="status">{notes.map(n => show(t, n)).join(' ')}</p>}
      {step && target && (
        <div style={{ border: '2px solid var(--stamp)', borderRadius: 8, padding: 12, margin: '12px 0' }}>
          {!step.confirm ? (
            <form onSubmit={next} aria-label={t('people.remove.for', { who: name(target) })}>
              <p style={{ marginTop: 0, fontWeight: 600 }}>{t('people.remove.for', { who: name(target) })}</p>
              <label>{t('people.reason')} <input value={reason} maxLength={200} onChange={e => setReason(e.target.value)} required /></label>{' '}
              <button type="submit" disabled={!reason.trim()}>{t('people.next')}</button>{' '}
              <button type="button" onClick={() => setStep(null)}>{t('people.back')}</button>
            </form>
          ) : (
            <div role="alertdialog" aria-label={t('people.remove.for', { who: name(target) })}>
              <p style={{ marginTop: 0 }}>{t('people.confirm', { who: name(target), role: t(`people.role.${target.role}`) })}</p>
              {target.role === 'guardian' && <ul>
                {target.phones.length > 0 && <li>{t('people.confirm.phones', { phones: target.phones.join(', ') })}</li>}
                <li>{target.rosterNumbers.length
                  ? t('people.confirm.children', { rolls: target.rosterNumbers.join(', ') })
                  : t('people.confirm.noChildren')}</li>
              </ul>}
              {target.role === 'guardian' && <p style={{ color: 'var(--warn)' }}>{t('people.confirm.sameLogin')}</p>}
              {target.role === 'crew' && (target.openTrips.length ? <>
                <p>{t('people.confirm.trips', { n: target.openTrips.length })}</p>
                <ul>{target.openTrips.map(x => (
                  <li key={x.tripId}>{t('people.trip', { date: date(x.serviceDate + 'T00:00:00'), status: t(`people.trip.${x.status}`) })}</li>
                ))}</ul>
              </> : <p>{t('people.confirm.noTrips')}</p>)}
              {running && <>
                <p style={{ color: 'var(--bad)', fontWeight: 600 }}>{t('people.confirm.running')}</p>
                <label><input type="checkbox" checked={runningAck} onChange={e => setRunningAck(e.target.checked)} /> {t('people.confirm.runningAck')}</label>
                <br />
              </>}
              <button type="button" onClick={() => void confirm(target)} disabled={busy || (running && !runningAck)}>{t(busy ? 'people.working' : 'people.yes')}</button>{' '}
              <button type="button" onClick={() => setStep({ ...step, confirm: false })} disabled={busy}>{t('people.back')}</button>
            </div>
          )}
          {error && <p role="alert" style={{ color: 'var(--bad)' }}>{show(t, error)}</p>}
        </div>
      )}
      {loadFailed && <p role="alert" style={{ color: 'var(--bad)' }}>{t('people.loadFailed')}</p>}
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
                  {m.status === 'active' && !m.you && m.role !== 'dispatcher' && (
                    <button type="button" aria-label={t('people.remove.for', { who: name(m) })} disabled={busy} onClick={() => start(m)}>{t('people.remove')}</button>
                  )}
                  {m.restorable && (
                    <button type="button" aria-label={t('people.restore.for', { who: name(m) })} disabled={busy} onClick={() => void undo(m)}>{t('people.restore')}</button>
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
