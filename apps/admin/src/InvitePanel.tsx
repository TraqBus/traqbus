// Invite parents and crew (ADR 0014). A code is shown once, when made, so new codes stay on screen
// until the dispatcher confirms they are printed or saved: they survive a school switch or reload in
// this tab (sessionStorage), leaving the page asks first, and codes that were since cancelled or
// replaced drop out so they are never printed. Slips print in English and Hindi together.
import { useCallback, useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { adminT } from '../../../packages/i18n/src/admin.ts';
import { locale } from '../../../packages/i18n/src/index.ts';
import { bulkInvitations, createInvitation, listInvitations, revokeInvitation, type Identity, type Invitation, type IssuedInvite } from './api.ts';
import { useLang } from './lang.tsx';

const SHOW = 200;
const en = adminT('en');
const hi = adminT('hi');

// For Excel: a BOM so Hindi names open correctly; every cell quoted; a leading = + - @ made text
// (no formulas from a typed name, and phones keep their +91), and so is a roll like 007.
export function csvOf(issued: IssuedInvite[]): string {
  const cell = (v: string) => `"${(/^([=+\-@\t\r]|0\d)/.test(v) ? "'" + v : v).replace(/"/g, '""')}"`;
  const rows = issued.map(({ invitation: i, code }) =>
    [i.role, i.rosterNumber ?? '', i.phone ?? '', i.name ?? '', code, i.expiresAt.slice(0, 10)].map(cell).join(','));
  return '\uFEFF' + ['role,roll,phone,name,code,valid_until', ...rows].join('\r\n') + '\r\n';
}

export function InvitePanel({ identity }: { identity: Identity }) {
  const { t, lang } = useLang();
  const [invitations, setInvitations] = useState<Invitation[] | null>(null);
  const [loadFailed, setLoadFailed] = useState(false);
  const unsavedKey = `traqbus.invites.unsaved.${identity.school}.${identity.user}`;
  const [issued, setIssued] = useState<IssuedInvite[]>(() => {
    try { return JSON.parse(sessionStorage.getItem(unsavedKey) ?? '[]') as IssuedInvite[]; } catch { return []; }
  });
  useEffect(() => {
    if (issued.length) sessionStorage.setItem(unsavedKey, JSON.stringify(issued));
    else sessionStorage.removeItem(unsavedKey);
  }, [issued, unsavedKey]);
  const [filter, setFilter] = useState('');
  const [crewName, setCrewName] = useState('');
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);

  const load = useCallback(async () => {
    try {
      const list = await listInvitations(identity);
      setInvitations(list);
      setLoadFailed(false);
      // A code cancelled or replaced since it was made must not be printed.
      const status = new Map(list.map(i => [i.id, i.status]));
      setIssued(prev => prev.filter(x => status.get(x.invitation.id) !== 'revoked'));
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

  function done() {
    if (window.confirm(t('invite.done.confirm', { n: issued.length }))) setIssued([]);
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
  const needle = filter.trim().toLowerCase();
  const matching = (invitations ?? []).filter(i => !needle || [i.rosterNumber, i.phone, i.name].some(v => v?.toLowerCase().includes(needle)));
  const shown = matching.slice(0, SHOW);
  const slips = (
    <>{issued.map(({ invitation: i, code }) => (
      <article key={i.id} aria-label={code} className="invite-slip">
        <div style={{ fontWeight: 700 }}>{en('invite.slip.app')}</div>
        <div>{i.role === 'crew' ? en('invite.slip.crew', { name: i.name ?? '' }) : en('invite.slip.roll', { roll: i.rosterNumber ?? '' })}</div>
        <div lang="hi">{i.role === 'crew' ? hi('invite.slip.crew', { name: i.name ?? '' }) : hi('invite.slip.roll', { roll: i.rosterNumber ?? '' })}</div>
        <div style={{ fontFamily: 'monospace', fontSize: 22, fontWeight: 700, letterSpacing: 2, margin: '8px 0' }}>{code}</div>
        <div>{en('invite.slip.steps')}</div>
        <div lang="hi">{hi('invite.slip.steps')}</div>
        <div style={{ color: 'var(--muted)' }}>{en('invite.slip.valid', { date: date(i.expiresAt, 'en') })}</div>
        <div lang="hi" style={{ color: 'var(--muted)' }}>{hi('invite.slip.valid', { date: date(i.expiresAt, 'hi') })}</div>
      </article>
    ))}</>
  );

  return (
    <section aria-label={t('invite.title')} style={{ marginTop: 32 }}>
      {/* Printing shows only the slips, two 90 mm columns on A4, nothing else of the page (so a long
          list does not print as blank pages). The print copy is a direct child of body. */}
      <style>{`
        .invite-slip { border: 1px dashed var(--crease); border-radius: 8px; padding: 10px; break-inside: avoid; font-size: 13px; }
        #invite-print { display: none; }
        @media print {
          @page { size: A4; margin: 10mm; }
          body > *:not(#invite-print) { display: none !important; }
          #invite-print { display: grid !important; grid-template-columns: repeat(2, 90mm); gap: 6mm; }
          #invite-print, #invite-print * { visibility: visible !important; }
        }`}</style>
      {issued.length > 0 && createPortal(<div id="invite-print" aria-hidden="true">{slips}</div>, document.body)}
      <h2>{t('invite.title')}</h2>
      <p style={{ color: 'var(--muted)', marginTop: 0 }}>{t('invite.help')}</p>
      <p style={{ color: 'var(--warn)' }}>{t('invite.bulk.when')}</p>
      <p>
        <button type="button" disabled={busy} onClick={() => void run(() => bulkInvitations(identity), t('invite.bulk.none'))}>{t('invite.bulk')}</button>{' '}
        <button type="button" disabled={busy} onClick={replaceLost}>{t('invite.replace')}</button>
      </p>
      <form onSubmit={e => { e.preventDefault(); const name = crewName.trim(); if (name) void run(async () => { const made = await createInvitation(identity, { role: 'crew', name }); setCrewName(''); return [made]; }); }}>
        <label>{t('invite.crew.name')} <input value={crewName} maxLength={80} onChange={e => setCrewName(e.target.value)} /></label>{' '}
        <button type="submit" disabled={busy || !crewName.trim()}>{t('invite.crew.add')}</button>
      </form>
      {note && <p role="status">{note}</p>}
      {failed && <p role="alert" style={{ color: 'var(--bad)' }}>{t('invite.failed')}</p>}

      {issued.length > 0 && (
        <div style={{ border: '2px solid var(--warn)', borderRadius: 8, padding: 12, marginTop: 16 }}>
          <h3 style={{ marginTop: 0 }}>{t('invite.issued.title', { n: issued.length })}</h3>
          <p role="status" style={{ color: 'var(--warn)', fontWeight: 600 }}>{t('invite.issued.warning')}</p>
          <button type="button" onClick={() => window.print()}>{t('invite.print')}</button>{' '}
          <button type="button" onClick={download}>{t('invite.download')}</button>{' '}
          <button type="button" onClick={done}>{t('invite.done')}</button>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, 300px)', gap: 12, marginTop: 16 }}>{slips}</div>
        </div>
      )}

      <h3>{t('invite.list.title')}</h3>
      {loadFailed && <p role="alert" style={{ color: 'var(--bad)' }}>{t('invite.loadFailed')}</p>}
      {invitations && invitations.length === 0 && <p>{t('invite.list.empty')}</p>}
      {invitations && invitations.length > 0 && <>
        <p>{t('invite.list.summary', { pending: count(['pending']), claimed: count(['claimed']), closed: count(['expired', 'revoked']) })}</p>
        <label>{t('invite.search')} <input type="search" value={filter} onChange={e => setFilter(e.target.value)} /></label>
        {matching.length > shown.length && <p role="status">{t('invite.showing', { shown: shown.length, total: matching.length })}</p>}
        <table>
          <thead><tr><th>{t('invite.col.who')}</th><th>{t('invite.col.status')}</th><th>{t('invite.col.expires')}</th><th /></tr></thead>
          <tbody>
            {shown.map(i => (
              <tr key={i.id}>
                <td>{who(i)}</td>
                <td>{t(`invite.status.${i.status}`)}</td>
                <td>{i.status === 'pending' ? date(i.expiresAt) : ''}</td>
                <td>
                  {i.status === 'pending' && <button type="button" aria-label={t('invite.cancel.for', { who: who(i) })} disabled={busy} onClick={() => void run(async () => { await revokeInvitation(identity, i.id); })}>{t('invite.cancel')}</button>}
                  {latest.has(i.id) && i.status !== 'claimed' && i.studentId && i.phone && (
                    <>{' '}<button type="button" aria-label={t('invite.newCode.for', { who: who(i) })} disabled={busy} onClick={() => void run(async () => [await createInvitation(identity, { role: 'guardian', studentId: i.studentId!, phone: i.phone! })])}>{t('invite.newCode')}</button></>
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
