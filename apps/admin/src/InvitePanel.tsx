// Invite parents and crew (ADR 0014). A code is shown once, when made, so new codes stay on screen
// until the dispatcher confirms they are printed or saved, and leaving the page asks first. Slips
// print in English and Hindi together, whatever the screen language.
import { useCallback, useEffect, useState } from 'react';
import { adminT } from '../../../packages/i18n/src/admin.ts';
import { locale } from '../../../packages/i18n/src/index.ts';
import { bulkInvitations, createInvitation, listInvitations, revokeInvitation, type Identity, type Invitation, type IssuedInvite } from './api.ts';
import { useLang } from './lang.tsx';

const en = adminT('en');
const hi = adminT('hi');

export function csvOf(issued: IssuedInvite[]): string {
  const cell = (v: string) => (/[",\n]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v);
  const rows = issued.map(({ invitation: i, code }) =>
    [i.role, i.rosterNumber ?? '', i.phone ?? '', i.name ?? '', code, i.expiresAt.slice(0, 10)].map(cell).join(','));
  return ['role,roll,phone,name,code,valid_until', ...rows].join('\n') + '\n';
}

export function InvitePanel({ identity }: { identity: Identity }) {
  const { t, lang } = useLang();
  const [invitations, setInvitations] = useState<Invitation[] | null>(null);
  const [loadFailed, setLoadFailed] = useState(false);
  const [issued, setIssued] = useState<IssuedInvite[]>([]);
  const [crewName, setCrewName] = useState('');
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);

  const load = useCallback(async () => {
    try {
      setInvitations(await listInvitations(identity));
      setLoadFailed(false);
    } catch {
      setLoadFailed(true);
    }
  }, [identity]);
  useEffect(() => { void load(); }, [load]);

  // Codes cannot be shown again: ask before the page is closed or reloaded while some are unsaved.
  useEffect(() => {
    if (!issued.length) return;
    const guard = (e: BeforeUnloadEvent) => { e.preventDefault(); e.returnValue = t('invite.leave'); return t('invite.leave'); };
    window.addEventListener('beforeunload', guard);
    return () => window.removeEventListener('beforeunload', guard);
  }, [issued.length, t]);

  async function run(work: () => Promise<IssuedInvite[] | void>, emptyNote?: string) {
    setBusy(true); setFailed(false); setNote(null);
    try {
      const made = await work();
      if (made) {
        if (!made.length && emptyNote) setNote(emptyNote);
        setIssued(prev => [...made, ...prev]);
      }
      await load();
    } catch {
      setFailed(true);
    } finally {
      setBusy(false);
    }
  }

  const pendingParents = (invitations ?? []).filter(i => i.role === 'guardian' && i.status === 'pending').length;
  function replaceLost() {
    if (!pendingParents) { setNote(t('invite.replace.none')); return; }
    if (!window.confirm(t('invite.replace.confirm', { n: pendingParents }))) return;
    void run(() => bulkInvitations(identity, { replacePending: true }));
  }

  function download() {
    const url = URL.createObjectURL(new Blob([csvOf(issued)], { type: 'text/csv' }));
    const a = document.createElement('a');
    a.href = url;
    a.download = `traqbus-invites-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  }

  const date = (iso: string, l = lang) => new Date(iso).toLocaleDateString(locale(l), { day: 'numeric', month: 'short', year: 'numeric' });
  const who = (i: Invitation) => (i.role === 'crew'
    ? t('invite.who.crew', { name: i.name ?? '' })
    : t('invite.who.parent', { roll: i.rosterNumber ?? '', phone: i.phone ?? '' }));
  // Offer a new code only on the newest invite for each student and phone (the list is newest first).
  const latest = new Set<string>();
  const seenPair = new Set<string>();
  for (const i of invitations ?? []) {
    const pair = `${i.studentId}|${i.phone}`;
    if (i.role === 'guardian' && !seenPair.has(pair)) { seenPair.add(pair); latest.add(i.id); }
  }
  const count = (status: Invitation['status'][]) => (invitations ?? []).filter(i => status.includes(i.status)).length;

  return (
    <section aria-label={t('invite.title')} style={{ marginTop: 32 }}>
      <style>{`@media print {
        body * { visibility: hidden; }
        #invite-slips, #invite-slips * { visibility: visible; }
        #invite-slips { position: absolute; left: 0; top: 0; }
      }`}</style>
      <h2>{t('invite.title')}</h2>
      <p style={{ color: '#6b7280', marginTop: 0 }}>{t('invite.help')}</p>
      <p>
        <button type="button" disabled={busy} onClick={() => void run(() => bulkInvitations(identity), t('invite.bulk.none'))}>{t('invite.bulk')}</button>{' '}
        <button type="button" disabled={busy} onClick={replaceLost}>{t('invite.replace')}</button>
      </p>
      <form onSubmit={e => { e.preventDefault(); const name = crewName.trim(); if (name) void run(async () => { const made = await createInvitation(identity, { role: 'crew', name }); setCrewName(''); return [made]; }); }}>
        <label>{t('invite.crew.name')} <input value={crewName} maxLength={80} onChange={e => setCrewName(e.target.value)} /></label>{' '}
        <button type="submit" disabled={busy || !crewName.trim()}>{t('invite.crew.add')}</button>
      </form>
      {note && <p role="status">{note}</p>}
      {failed && <p role="alert" style={{ color: '#b91c1c' }}>{t('invite.failed')}</p>}

      {issued.length > 0 && (
        <div style={{ border: '2px solid #b45309', borderRadius: 8, padding: 12, marginTop: 16 }}>
          <h3 style={{ marginTop: 0 }}>{t('invite.issued.title', { n: issued.length })}</h3>
          <p role="alert" style={{ color: '#92400e', fontWeight: 600 }}>{t('invite.issued.warning')}</p>
          <button type="button" onClick={() => window.print()}>{t('invite.print')}</button>{' '}
          <button type="button" onClick={download}>{t('invite.download')}</button>{' '}
          <button type="button" onClick={() => setIssued([])}>{t('invite.done')}</button>
          <div id="invite-slips" style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, 300px)', gap: 12, marginTop: 16 }}>
            {issued.map(({ invitation: i, code }) => (
              <article key={i.id} aria-label={code} style={{ border: '1px dashed #9ca3af', borderRadius: 8, padding: 10, breakInside: 'avoid', fontSize: 13 }}>
                <div style={{ fontWeight: 700 }}>{en('invite.slip.app')}</div>
                <div>{i.role === 'crew' ? en('invite.slip.crew', { name: i.name ?? '' }) : en('invite.slip.roll', { roll: i.rosterNumber ?? '' })}</div>
                <div lang="hi">{i.role === 'crew' ? hi('invite.slip.crew', { name: i.name ?? '' }) : hi('invite.slip.roll', { roll: i.rosterNumber ?? '' })}</div>
                <div style={{ fontFamily: 'monospace', fontSize: 22, fontWeight: 700, letterSpacing: 2, margin: '8px 0' }}>{code}</div>
                <div>{en('invite.slip.steps')}</div>
                <div lang="hi">{hi('invite.slip.steps')}</div>
                <div style={{ color: '#4b5563' }}>{en('invite.slip.valid', { date: date(i.expiresAt, 'en') })}</div>
                <div lang="hi" style={{ color: '#4b5563' }}>{hi('invite.slip.valid', { date: date(i.expiresAt, 'hi') })}</div>
              </article>
            ))}
          </div>
        </div>
      )}

      <h3>{t('invite.list.title')}</h3>
      {loadFailed && <p role="alert" style={{ color: '#b91c1c' }}>{t('invite.loadFailed')}</p>}
      {invitations && invitations.length === 0 && <p>{t('invite.list.empty')}</p>}
      {invitations && invitations.length > 0 && <>
        <p>{t('invite.list.summary', { pending: count(['pending']), claimed: count(['claimed']), closed: count(['expired', 'revoked']) })}</p>
        <table>
          <thead><tr><th>{t('invite.col.who')}</th><th>{t('invite.col.status')}</th><th>{t('invite.col.expires')}</th><th /></tr></thead>
          <tbody>
            {invitations.map(i => (
              <tr key={i.id}>
                <td>{who(i)}</td>
                <td>{t(`invite.status.${i.status}`)}</td>
                <td>{i.status === 'pending' ? date(i.expiresAt) : ''}</td>
                <td>
                  {i.status === 'pending' && <button type="button" disabled={busy} onClick={() => void run(async () => { await revokeInvitation(identity, i.id); })}>{t('invite.cancel')}</button>}
                  {latest.has(i.id) && i.status !== 'claimed' && i.studentId && i.phone && (
                    <>{' '}<button type="button" disabled={busy} onClick={() => void run(async () => [await createInvitation(identity, { role: 'guardian', studentId: i.studentId!, phone: i.phone! })])}>{t('invite.newCode')}</button></>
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
