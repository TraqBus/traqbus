// Trip exceptions on one trip board row (ADR 0015): cancel a scheduled trip (reason, then a
// confirm step), end a running one, report a delay, or change the bus or crew before it starts.
// Shows a badge for a cancelled or late trip, or one whose crew phone went silent. Kept apart from App.tsx so the board itself stays small.
import { schoolToday } from '../../../packages/api-client/src/service-date.ts';
import { useEffect, useState, type FormEvent } from 'react';
import { cancelTrip, endTripByOffice, listVehicles, reassignTrip, reportDelay, type CrewMember, type Identity, type Reassignment, type TripRow, type Vehicle } from './api.ts';
import { useLang } from './lang.tsx';
import { errorMsg, msg, show, type Msg } from './messages.ts';
import type { ReasonCode } from '../../../packages/i18n/src/index.ts';

const REASON_CODES: ReasonCode[] = ['weather', 'breakdown', 'school_closed', 'other'];

export const DELAY_CHOICES = [5, 10, 15, 20, 30, 45, 60, 90, 120];
type Mode = null | 'cancel' | 'confirm' | 'delay' | 'change' | 'end' | 'endConfirm';

export function TripActions({ identity, trip, crew, serviceDate, onChanged }: {
  identity: Identity; trip: TripRow; crew: CrewMember[]; serviceDate: string; onChanged: () => void;
}) {
  const { t } = useLang();
  const [mode, setMode] = useState<Mode>(null);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<Msg | null>(null);
  const [error, setError] = useState<Msg | null>(null);
  const [reason, setReason] = useState('');
  const [reasonCode, setReasonCode] = useState<ReasonCode | ''>('');
  const [endReason, setEndReason] = useState('');
  const [minutes, setMinutes] = useState(15);
  const [delayNote, setDelayNote] = useState('');
  const [crewId, setCrewId] = useState(trip.crewId ?? '');
  const [vehicleId, setVehicleId] = useState(trip.vehicleId ?? '');
  // The trip as it was when the change form opened. Its choices are only right for that trip: once
  // the trip starts or a colleague moves it, saving them could undo or drop something unseen.
  const [opened, setOpened] = useState(trip);

  const [vehicles, setVehicles] = useState<Vehicle[] | null>(null);
  useEffect(() => {
    if (mode !== 'change') return;
    let current = true;
    listVehicles(identity).then(list => {
      if (current) setVehicles(list);
    }).catch(err => {
      if (current) setError(errorMsg(err));
    });
    return () => { current = false; };
  }, [mode, identity]);
  const openChange = () => {
    setVehicles(null);
    setOpened(trip);
    setCrewId(trip.crewId ?? '');
    setVehicleId(trip.vehicleId ?? '');
    open('change');
  };
  const open = (next: Mode) => { setMode(next); setError(null); setNote(null); };
  async function run(work: () => Promise<Msg>) {
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      setNote(await work());
      setMode(null);
      onChanged();
    } catch (e) {
      setError(errorMsg(e));
    } finally {
      setBusy(false);
    }
  }

  const onCancel = (e: FormEvent) => { e.preventDefault(); if (reason.trim()) setMode('confirm'); };
  const confirmCancel = () => run(async () => { await cancelTrip(identity, trip.tripId, reason.trim(), reasonCode || undefined); return msg('actions.done.cancelled'); });
  const onEnd = (e: FormEvent) => { e.preventDefault(); if (endReason.trim()) setMode('endConfirm'); };
  const confirmEnd = () => run(async () => { await endTripByOffice(identity, trip.tripId, endReason.trim()); return msg('actions.done.ended'); });
  const onDelay = (e: FormEvent) => {
    e.preventDefault();
    void run(async () => { await reportDelay(identity, trip.tripId, minutes, delayNote.trim() || undefined); return msg('actions.done.delayed'); });
  };
  const onChange = (e: FormEvent) => {
    e.preventDefault();
    const change: Reassignment = {};
    if (scheduled && crewId && crewId !== opened.crewId) change.crewId = crewId;
    const bus = vehicleId || null;
    if (bus !== (opened.vehicleId ?? null)) {
      change.vehicleId = bus;
      // Without a bus the trip falls back to the crew phone for location.
      if (bus === null && trip.locationSource === 'device') change.locationSource = 'phone';
    }
    if (!Object.keys(change).length) { setNote(msg('actions.done.unchanged')); setMode(null); return; }
    void run(async () => {
      const result = await reassignTrip(identity, trip.tripId, change);
      return msg(result.changed ? 'actions.done.changed' : 'actions.done.unchanged');
    });
  };

  const scheduled = trip.status === 'scheduled';
  const running = scheduled || trip.status === 'active';
  const canDelay = running && serviceDate === schoolToday();
  const canChange = scheduled || (trip.status === 'active' && trip.locationSource === 'phone');
  // The board refreshes by itself. Close a form only when it no longer applies to the trip, and say so.
  const applies = mode === null || (mode === 'cancel' || mode === 'confirm' ? scheduled
    : mode === 'end' || mode === 'endConfirm' ? trip.status === 'active' : mode === 'delay' ? canDelay
      : canChange && trip.status === opened.status && trip.crewId === opened.crewId && trip.vehicleId === opened.vehicleId);
  useEffect(() => { if (!applies && !busy) { setMode(null); setNote(msg('actions.closed')); } }, [applies, busy]);
  const clearDelay = () => run(async () => {
    await reportDelay(identity, trip.tripId, 0);
    return msg('actions.cleared');
  });
  return (
    <div>
      <div className="chips">
        {trip.status === 'cancelled' && <span className="badge bad" title={trip.cancelReason ?? undefined}>{t('actions.badge.cancelled')}</span>}
        {trip.delay && running && <span className="badge warn" title={trip.delay.note ?? undefined}>{t('actions.badge.late', { n: trip.delay.minutes })}</span>}
      </div>
      {running && mode === null && (
        <span>
          {scheduled && <button type="button" onClick={() => open('cancel')}>{t('actions.cancel')}</button>}{' '}
          {trip.status === 'active' && <button type="button" onClick={() => open('end')}>{t('actions.end')}</button>}{' '}
          {canDelay && <button type="button" onClick={() => open('delay')}>{t('actions.delay')}</button>}{' '}
          {canDelay && trip.delay && <button type="button" disabled={busy} onClick={clearDelay}>{t('actions.clear')}</button>}{' '}
          {canChange && <button type="button" onClick={openChange}>{t(scheduled ? 'actions.change' : 'actions.busChange')}</button>}
        </span>
      )}
      {mode === 'cancel' && (
        <form onSubmit={onCancel}>
          <label>{t('actions.cancelReason')} <input value={reason} maxLength={200} onChange={e => setReason(e.target.value)} required /></label>{' '}
          <label>{t('actions.reasonCode')}{' '}
            <select value={reasonCode} onChange={e => setReasonCode(e.target.value as ReasonCode | '')}>
              <option value="">{t('actions.reasonCode.none')}</option>
              {REASON_CODES.map(code => <option key={code} value={code}>{t(`actions.reason.${code}`)}</option>)}
            </select>
          </label>{' '}
          <button type="submit" disabled={!reason.trim()}>{t('actions.cancelNext')}</button>{' '}
          <button type="button" onClick={() => setMode(null)}>{t('actions.back')}</button>
        </form>
      )}
      {mode === 'confirm' && (
        <div role="alertdialog" aria-label={t('actions.cancel')}>
          <p style={{ margin: '4px 0' }}>{t('actions.cancelConfirm')}</p>
          <button type="button" onClick={confirmCancel} disabled={busy}>{t(busy ? 'actions.working' : 'actions.cancelYes')}</button>{' '}
          <button type="button" onClick={() => setMode('cancel')} disabled={busy}>{t('actions.back')}</button>
        </div>
      )}
      {mode === 'end' && (
        <form onSubmit={onEnd}>
          <label>{t('actions.endReason')} <input value={endReason} maxLength={200} onChange={e => setEndReason(e.target.value)} required /></label>{' '}
          <button type="submit" disabled={!endReason.trim()}>{t('actions.cancelNext')}</button>{' '}
          <button type="button" onClick={() => setMode(null)}>{t('actions.back')}</button>
        </form>
      )}
      {mode === 'endConfirm' && (
        <div role="alertdialog" aria-label={t('actions.end')}>
          <p style={{ margin: '4px 0' }}>{t('actions.endConfirm')}</p>
          <button type="button" onClick={confirmEnd} disabled={busy}>{t(busy ? 'actions.working' : 'actions.endYes')}</button>{' '}
          <button type="button" onClick={() => setMode('end')} disabled={busy}>{t('actions.back')}</button>
        </div>
      )}
      {canDelay && mode === 'delay' && (
        <form onSubmit={onDelay}>
          <label>{t('actions.delayMinutes')}{' '}
            <select value={minutes} onChange={e => setMinutes(Number(e.target.value))}>
              {DELAY_CHOICES.map(n => <option key={n} value={n}>{t('actions.minutes', { n })}</option>)}
            </select>
          </label>{' '}
          <label>{t('actions.delayNote')} <input value={delayNote} maxLength={140} onChange={e => setDelayNote(e.target.value)} /></label>{' '}
          <button type="submit" disabled={busy}>{t(busy ? 'actions.working' : 'actions.delaySend')}</button>{' '}
          <button type="button" onClick={() => setMode(null)} disabled={busy}>{t('actions.back')}</button>
        </form>
      )}
      {canChange && mode === 'change' && (
        <form onSubmit={onChange}>
          {scheduled && <label>{t('actions.crew')}{' '}
            <select value={crewId} onChange={e => setCrewId(e.target.value)}>
              {!crew.some(c => c.userId === trip.crewId) && <option value={trip.crewId ?? ''}>{trip.crewName || trip.crewId || t('publish.chooseCrew')}</option>}
              {crew.map(c => <option key={c.userId} value={c.userId}>{c.name && crew.some(o => o !== c && o.name === c.name) ? `${c.name} (${c.userId.slice(-4)})` : c.name || c.userId}</option>)}
            </select>
          </label>}{' '}
          <label>{t('actions.bus')}{' '}
            <select disabled={!vehicles} required={!scheduled} value={vehicleId} onChange={e => setVehicleId(e.target.value)}>
              {(scheduled || !trip.vehicleId) && <option disabled={!scheduled} value="">{t('actions.noBus')}</option>}
              {trip.vehicleId && !vehicles?.some(v => v.id === trip.vehicleId) && <option value={trip.vehicleId}>{trip.vehicleRegistration || trip.registration || trip.vehicleId}</option>}
              {vehicles?.filter(v => trip.status !== 'active' || !v.activeTripId || v.activeTripId === trip.tripId || v.id === trip.vehicleId)
                .map(v => <option key={v.id} value={v.id} disabled={trip.status === 'active' && !!v.activeTripId && v.activeTripId !== trip.tripId}>{v.registration}</option>)}
            </select>
          </label>{' '}
          <button type="submit" disabled={busy || (!scheduled && !vehicles)}>{t(busy ? 'actions.working' : 'actions.save')}</button>{' '}
          <button type="button" onClick={() => setMode(null)} disabled={busy}>{t('actions.back')}</button>
        </form>
      )}
      {note && <p role="status" style={{ margin: '4px 0', color: 'var(--ok)' }}>{show(t, note)}</p>}
      {error && <p role="alert" style={{ margin: '4px 0', color: 'var(--bad)' }}>{show(t, error)}</p>}
    </div>
  );
}
