// Shared wording for the guardian view (web and native), so both apps say the same thing, in
// the reader's language (#117). Pure: no React, no I/O.
import { ApiError, type Snapshot } from './index.ts';
import { locale, translator, type Lang, type Msg } from '../../i18n/src/index.ts';

// A choice made on this device that never reached the server (a save failed offline) is sent again,
// not overwritten. Otherwise the server's language wins when set (every switch is saved there, so
// it follows the parent across devices). Unset: send a choice already made here, else ask once.
export function languageAction(server: Lang | null, chosenHere: boolean, unsynced = false): 'adopt' | 'upload' | 'ask' {
  if (chosenHere && unsynced) return 'upload';
  return server ? 'adopt' : chosenHere ? 'upload' : 'ask';
}

// What to tell a parent when a request fails. Never the server's raw English error text.
// retrying: only where the app really does retry by itself (live polling).
export function errorMsg(error: unknown, retrying = false): Msg {
  if (error instanceof ApiError) return error.status === 401 ? { key: 'error.signIn' } : { key: 'error.generic', vars: { status: error.status } };
  return { key: retrying ? 'error.offlineRetrying' : 'error.offline' };
}

export const CLIENT_STALE_MS = 20_000;

// The line about the child's stop. null when the trip has no route or the child has no stop.
// Minutes count down locally between polls and round up, so "Arriving" means the estimate has
// actually run out; long estimates are hedged. With a stale position only the last estimate is
// shown, as it was, and marked as possibly out of date (the age line says how old).
export function stopLine(snapshot: Snapshot, fetchedAt: number, now: number, lang: Lang = 'en'): string | null {
  const t = translator(lang);
  const stop = snapshot.stop;
  if (!stop) return null;
  if (snapshot.status !== 'active') return t('stop.label', { stop: stop.name });
  const delayed = snapshot.freshness !== 'fresh' || now - fetchedAt > CLIENT_STALE_MS;
  if (delayed) {
    return snapshot.eta ? t('stop.last', { n: Math.max(1, Math.ceil(snapshot.eta.etaSeconds / 60)), stop: stop.name }) : t('stop.paused', { stop: stop.name });
  }
  if (!snapshot.eta) return t('stop.label', { stop: stop.name });
  const minutes = Math.ceil((snapshot.eta.etaSeconds - (now - fetchedAt) / 1000) / 60);
  if (minutes < 1) return t('stop.arriving', { stop: stop.name });
  if (minutes >= 15) return t('stop.roughly', { n: Math.round(minutes / 5) * 5, stop: stop.name });
  return t('stop.about', { n: minutes, stop: stop.name });
}

// Never present an old point as live: age comes from the server's receive age at fetch time.
export function ageText(snapshot: Snapshot, fetchedAt: number, now: number, lang: Lang = 'en'): string | null {
  if (!snapshot.latest || snapshot.freshness === 'completed') return null;
  const t = translator(lang);
  const seconds = Math.max(0, Math.round((snapshot.latest.receiveAgeMs + (now - fetchedAt)) / 1000));
  return seconds < 60 ? t('age.seconds', { n: seconds }) : t('age.minutes', { n: Math.floor(seconds / 60) });
}

export const leadLabel = (minutes: number, lang: Lang = 'en') => minutes === 0 ? translator(lang)('alert.off') : translator(lang)('alert.minutes', { n: minutes });

// The child's boarding mark from the bus crew (ADR 0012), with the time in the reader's language.
export function attendanceLine(snapshot: Snapshot, lang: Lang = 'en'): string | null {
  const a = snapshot.attendance;
  if (!a) return null;
  const t = translator(lang);
  const time = new Date(a.at).toLocaleTimeString(locale(lang), { hour: 'numeric', minute: '2-digit' });
  if (a.state === 'boarded') return t('attendance.boarded', { time });
  if (a.state === 'dropped') return t('attendance.dropped', { time });
  return t('attendance.absent');
}

// Trip exceptions (ADR 0015) for the guardian view: a cancelled trip, or one running late.
// Returns the headline and a second line, or null when there is nothing to say.
export function exceptionLines(snapshot: Snapshot, lang: Lang = 'en'): { title: string; detail: string } | null {
  const t = translator(lang);
  if (snapshot.status === 'cancelled') {
    const reason = snapshot.cancelReason;
    // 'other' says nothing useful, so no reason line.
    return { title: t('trip.cancelled'), detail: reason && reason !== 'other' ? t('cancel.reasonBody', { reason: t(`reason.${reason}`) }) : t('trip.cancelledBody') };
  }
  const d = snapshot.delay;
  if (!d || (snapshot.status !== 'scheduled' && snapshot.status !== 'active')) return null;
  const time = new Date(d.reportedAt).toLocaleTimeString(locale(lang), { hour: 'numeric', minute: '2-digit' });
  return { title: t('trip.late', { n: d.minutes }), detail: t('trip.lateReported', { time }) };
}
