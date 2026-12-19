// Routes and stops for the dispatcher: create, edit, reorder, copy as the return leg, delete,
// and put students on stops. Every save sends the version it loaded; a 409 asks for a reload
// instead of overwriting someone else's edit.
import { useEffect, useMemo, useRef, useState } from 'react';
import {
  ApiError, assignStudent, deleteRoute, listAssignments, listRoutes, putAssignments, putRoute, unassignStudent,
  type Identity, type Route, type StopAssignment, type Student,
} from './api.ts';
import { BusMap } from './BusMap.tsx';
import { emptyDraft, move, newId, parseLocation, reversedCopy, toDraft, toStops, type Draft } from './routes-model.ts';
import { studentName } from '../../../packages/api-client/src/index.ts';
import { useLang } from './lang.tsx';
import { errorMsg, msg, serverReason, show, type Msg } from './messages.ts';

type Stranded = { studentId: string; stopId: string }[];
const studentsIn = (e: unknown) => (e instanceof ApiError ? (e.body as { students?: Stranded } | null)?.students : undefined);

export function RoutesPanel({ identity, students, onRoutes }: { identity: Identity; students: Student[]; onRoutes?: (routes: Route[]) => void }) {
  const { t } = useLang();
  const [routes, setRoutes] = useState<Route[] | null>(null);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [dirty, setDirty] = useState(false);
  const [stranded, setStranded] = useState<Stranded | null>(null);
  const [reassign, setReassign] = useState<Record<string, string>>({});
  const [stale, setStale] = useState(false);
  const [busy, setBusy] = useState(false);
  const [focusStop, setFocusStop] = useState<string | null>(null);
  const [placing, setPlacing] = useState<string | null>(null); // the stop the next map click places
  const [message, setMessage] = useState<Msg | null>(null);
  const [error, setError] = useState<Msg | null>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const byId = useMemo(() => new Map(students.map(s => [s.studentId, s])), [students]);
  const roll = useMemo(() => new Map(students.map(s => [s.studentId, s.rosterNumber])), [students]);
  // A list of students by name, else roll number; an id not in the roster is shown as is.
  const who = (ids: string[]) => ids.map(id => { const s = byId.get(id); return s ? studentName(s) ?? t('student.roll', { roll: s.rosterNumber }) : id; }).join(', ');
  // For stored messages: roll numbers only (data, not words), so a language switch cannot leave
  // "roll" in the old language. The message itself says they are roll numbers.
  const rolls = (ids: string[]) => ids.map(id => roll.get(id) ?? id).join(', ');

  // Returns the fresh list, or null if loading failed (the error is shown).
  async function load(): Promise<Route[] | null> {
    try {
      const list = await listRoutes(identity);
      setRoutes(list);
      onRoutes?.(list);
      return list;
    } catch (e) {
      setError(errorMsg(e));
      return null;
    }
  }
  useEffect(() => { void load(); }, [identity.school, identity.user]); // eslint-disable-line react-hooks/exhaustive-deps

  function open(next: Draft | null): boolean {
    if (dirty && !window.confirm(t('routes.discardConfirm'))) return false;
    setDraft(next); setDirty(false); setStranded(null); setReassign({}); setStale(false); setMessage(null); setError(null);
    return true;
  }

  // After a conflict: take the server's current route, or close the editor if it is gone.
  async function reload() {
    setStale(false);
    const list = await load();
    if (!list || !draft) return;
    const current = list.find(r => r.id === draft.id);
    setDirty(false); setStranded(null); setReassign({});
    if (current) { setDraft(toDraft(current)); setError(null); setMessage(msg('routes.reloaded')); }
    else { setDraft(null); setError(msg('routes.gone')); }
  }

  async function save() {
    if (!draft || busy) return;
    const checked = toStops(draft);
    if ('problem' in checked) { setError(checked.problem); return; }
    // Only send moves for stops still being removed, to stops that still exist.
    const keep = new Set(checked.stops.map(s => s.id));
    const moves = Object.fromEntries(Object.entries(reassign).filter(([from, to]) => !keep.has(from) && keep.has(to)));
    setBusy(true); setError(null); setMessage(null);
    try {
      const saved = await putRoute(identity, draft.id, {
        name: draft.name.trim(), stops: checked.stops, version: draft.version,
        reassign: Object.keys(moves).length ? moves : undefined,
      });
      setStranded(null); setReassign({}); setDirty(false);
      setDraft(toDraft(saved));
      setMessage(msg('routes.saved', { name: saved.name }));
      await load();
    } catch (e) {
      const students = studentsIn(e);
      if (e instanceof ApiError && e.status === 409) {
        if (students?.length) setStranded(students);
        else setStale(true);
      }
      setError(students?.length ? msg('routes.stranded', { students: rolls(students.map(s => s.studentId)) })
        : errorMsg(e, e instanceof ApiError && serverReason(e)?.startsWith('Route is archived') ? 'routes.archivedConflict' : 'routes.stale'));
    } finally {
      setBusy(false);
    }
  }

  async function copyReturn(route: Route) {
    if (busy) return;
    const copy = reversedCopy(route);
    if (!open(copy)) return;
    const checked = toStops(copy);
    if ('problem' in checked) { setError(checked.problem); return; }
    setBusy(true);
    let saved: Route | null = null;
    try {
      saved = await putRoute(identity, copy.id, { name: copy.name, stops: checked.stops });
      const carried = await listAssignments(identity, route.id);
      if (carried.length) await putAssignments(identity, saved.id, carried);
      setDraft(toDraft(saved));
      setMessage(msg('routes.copied', { name: saved.name, n: carried.length }));
    } catch (e) {
      if (saved) { setDraft(toDraft(saved)); setError(msg('routes.copyPartial', { name: saved.name })); }
      else { setDraft(null); setError(errorMsg(e)); }
    } finally {
      setBusy(false);
      await load();
    }
  }

  async function remove(route: Route) {
    if (!window.confirm(t('routes.deleteConfirm', { name: route.name }))) return;
    setBusy(true); setError(null); setMessage(null);
    try {
      const outcome = await deleteRoute(identity, route.id);
      setMessage(msg(outcome.archived ? 'routes.archived' : 'routes.deleted', { name: route.name }));
      if (draft?.id === route.id) { setDraft(null); setDirty(false); }
      await load();
    } catch (e) {
      const students = studentsIn(e);
      setError(students?.length ? msg('routes.deleteBlocked', { name: route.name, students: rolls(students.map(s => s.studentId)) }) : errorMsg(e));
    } finally {
      setBusy(false);
      heading.current?.focus();
    }
  }

  const edit = (patch: Partial<Draft>) => { if (draft) { setDraft({ ...draft, ...patch }); setDirty(true); } };
  const editStop = (i: number, patch: Partial<Draft['stops'][number]>) =>
    draft && edit({ stops: draft.stops.map((s, j) => (j === i ? { ...s, ...patch } : s)) });
  const pins = useMemo(() => (draft?.stops ?? []).flatMap((s, i) => {
    const at = parseLocation(s.location);
    return at ? [{ id: s.id, ...at, label: String(i + 1), tone: s.id === placing ? 'picked' as const : 'stop' as const }] : [];
  }), [draft?.stops, placing]);
  const place = (id: string | null, at: { lat: number; lng: number }) => {
    const i = draft?.stops.findIndex(s => s.id === id) ?? -1;
    if (i < 0) return;
    editStop(i, { location: `${at.lat}, ${at.lng}` });
    setPlacing(null);
  };
  const remaining = draft?.stops.filter(s => s.name.trim()) ?? [];
  const removedStops = [...new Set((stranded ?? []).map(s => s.stopId))];
  const savedRoute = draft ? routes?.find(r => r.id === draft.id) : undefined;

  return (
    <section aria-label={t('routes.title')} style={{ marginTop: 32 }}>
      <h2 ref={heading} tabIndex={-1}>{t('routes.title')}</h2>
      <p role="alert" style={{ color: 'var(--bad)', minHeight: '1.25em', margin: '8px 0' }}>{show(t, error)}</p>
      <p role="status" style={{ color: 'var(--ok)', minHeight: '1.25em', margin: '8px 0' }}>{show(t, message)}</p>
      {stale && <p><button type="button" onClick={() => void reload()}>{t('routes.reload')}</button> {t('routes.reloadNote')}</p>}

      {routes && routes.length === 0 && <p>{t('routes.none')}</p>}
      {routes && routes.length > 0 && (
        <ul aria-label={t('routes.list')} className="rows">
          {routes.map(r => (
            <li key={r.id}>
              <div className="row-main"><strong>{r.name}</strong> <span className="muted">{t('routes.stopCount', { n: r.stops.length })}</span>
                <ol className="stop-line" aria-label={t('routes.stopsInOrder')}>{r.stops.map(stop => <li key={stop.id}>{stop.name}{stop.time && <> {stop.time}</>}</li>)}</ol></div>
              <button type="button" onClick={() => open(toDraft(r))} aria-label={t('routes.editLabel', { name: r.name })}>{t('action.edit')}</button>{' '}
              <button type="button" onClick={() => void copyReturn(r)} disabled={busy} aria-label={t('routes.copyLabel', { name: r.name })}>{t('routes.copy')}</button>{' '}
              <button type="button" onClick={() => void remove(r)} disabled={busy} aria-label={t('routes.deleteLabel', { name: r.name })}>{t('action.delete')}</button>
            </li>
          ))}
        </ul>
      )}
      <button type="button" className={draft ? undefined : 'primary'} onClick={() => open(emptyDraft())}>{t('routes.new')}</button>

      {draft && (
        <form aria-label={t('routes.editor')} onSubmit={e => { e.preventDefault(); void save(); }}
          style={{ border: '1px solid var(--line)', borderRadius: 10, padding: 16, marginTop: 16 }}>
          <label>{t('routes.name')} <input value={draft.name} onChange={e => edit({ name: e.target.value })} maxLength={120} required /></label>
          <p style={{ color: 'var(--muted)', margin: '8px 0' }}>{t('routes.locationHelp')}</p>
          <ol aria-label={t('routes.stopsInOrder')} className="stop-edit">
            {draft.stops.map((s, i) => (
              <li key={s.id}>
                <label>{t('routes.stopName', { n: i + 1 })} <input value={s.name} onChange={e => editStop(i, { name: e.target.value })} maxLength={120} autoFocus={s.id === focusStop} /></label>{' '}
                <label>{t('routes.stopLocation', { n: i + 1 })} <input value={s.location} onChange={e => editStop(i, { location: e.target.value })} placeholder="28.6139, 77.2090" /></label>{' '}
                <label>{t('routes.stopTime', { n: i + 1 })} <input type="time" value={s.time ?? ''} onChange={e => editStop(i, { time: e.target.value })} /></label>{' '}
                <button type="button" aria-pressed={placing === s.id} aria-label={t('routes.placeLabel', { n: i + 1 })} onClick={() => setPlacing(placing === s.id ? null : s.id)}>{t('routes.place')}</button>{' '}
                <button type="button" onClick={() => edit({ stops: move(draft.stops, i, i - 1) })} disabled={i === 0} aria-label={t('routes.upLabel', { n: i + 1 })}>{t('routes.up')}</button>{' '}
                <button type="button" onClick={() => edit({ stops: move(draft.stops, i, i + 1) })} disabled={i === draft.stops.length - 1} aria-label={t('routes.downLabel', { n: i + 1 })}>{t('routes.down')}</button>{' '}
                <button type="button" onClick={() => edit({ stops: draft.stops.filter((_, j) => j !== i) })}
                  aria-label={s.name ? t('routes.removeNamedLabel', { n: i + 1, name: s.name }) : t('routes.removeLabel', { n: i + 1 })}>{t('routes.remove')}</button>
              </li>
            ))}
          </ol>
          <button type="button" disabled={draft.stops.length >= 100}
            onClick={() => { const id = newId(); setFocusStop(id); edit({ stops: [...draft.stops, { id, name: '', location: '' }] }); }}>{t('routes.addStop')}</button>

          <div className="route-map">
            <p className="muted" role="status">{placing ? t('routes.placing', { n: draft.stops.findIndex(s => s.id === placing) + 1 }) : t('routes.mapHelp')}</p>
            <BusMap key={draft.id} label={t('map.route')} pins={pins} line onPick={at => place(placing, at)} onMove={place} />
          </div>

          {stranded && (
            <fieldset style={{ marginTop: 12 }}>
              <legend>{t('routes.strandedLegend')}</legend>
              {removedStops.map(stopId => (
                <p key={stopId}>
                  <label>{t('routes.moveTo', { students: who(stranded.filter(s => s.stopId === stopId).map(s => s.studentId)) })}{' '}
                    <select value={reassign[stopId] ?? ''} onChange={e => setReassign({ ...reassign, [stopId]: e.target.value })}>
                      <option value="">{t('routes.chooseStop')}</option>
                      {remaining.map(s => <option key={s.id} value={s.id}>{s.name}</option>)}
                    </select>
                  </label>
                </p>
              ))}
            </fieldset>
          )}

          <p>
            <button type="submit" disabled={busy || (!!stranded && removedStops.some(id => !reassign[id] || !remaining.some(s => s.id === reassign[id])))}>{t(busy ? 'routes.saving' : 'routes.save')}</button>{' '}
            <button type="button" onClick={() => open(null)}>{t('action.close')}</button>
          </p>
        </form>
      )}

      {savedRoute && <Assignments key={savedRoute.id} identity={identity} route={savedRoute} students={students} />}
    </section>
  );
}

// Which stop each student boards at on this route. Single changes save immediately; the bulk
// action re-reads the server's assignments first so it does not undo someone else's change.
function Assignments({ identity, route, students }: { identity: Identity; route: Route; students: Student[] }) {
  const { t } = useLang();
  const [assigned, setAssigned] = useState<Record<string, string> | null>(null);
  const [error, setError] = useState<Msg | null>(null);
  const [saving, setSaving] = useState<string | null>(null);
  const [filter, setFilter] = useState('');
  const [bulkStop, setBulkStop] = useState('');
  const [loadFailed, setLoadFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const toMap = (list: StopAssignment[]) => Object.fromEntries(list.map(a => [a.studentId, a.stopId]));
  useEffect(() => {
    let live = true;
    setAssigned(null); setLoadFailed(false);
    listAssignments(identity, route.id).then(
      list => { if (live) setAssigned(toMap(list)); },
      () => { if (live) { setLoadFailed(true); setError(msg('assign.loadFailed')); } },
    );
    return () => { live = false; };
  }, [route.id, route.version, attempt]); // eslint-disable-line react-hooks/exhaustive-deps

  const sorted = useMemo(() => [...students].sort((a, b) => a.rosterNumber.localeCompare(b.rosterNumber, undefined, { numeric: true })), [students]);
  const needle = filter.trim().toLowerCase();
  const shown = needle ? sorted.filter(s => [s.rosterNumber, s.studentId, s.name].some(v => v?.toLowerCase().includes(needle))) : sorted;

  async function change(studentId: string, stopId: string) {
    setSaving(studentId); setError(null);
    try {
      if (stopId) await assignStudent(identity, route.id, studentId, stopId);
      else await unassignStudent(identity, route.id, studentId);
      setAssigned(a => {
        const next = { ...a };
        if (stopId) next[studentId] = stopId; else delete next[studentId];
        return next;
      });
    } catch (e) {
      setError(errorMsg(e));
    } finally {
      setSaving(null);
    }
  }

  async function setAllShown() {
    if (!bulkStop || shown.length === 0) return;
    const stopName = route.stops.find(s => s.id === bulkStop)?.name ?? bulkStop;
    if (!window.confirm(t('assign.bulkConfirm', { n: shown.length, stop: stopName }))) return;
    setSaving('*'); setError(null);
    try {
      const current = toMap(await listAssignments(identity, route.id));
      for (const s of shown) current[s.studentId] = bulkStop;
      const list = Object.entries(current).map(([studentId, stopId]) => ({ studentId, stopId }));
      setAssigned(toMap(await putAssignments(identity, route.id, list)));
    } catch (e) {
      setError(errorMsg(e));
    } finally {
      setSaving(null);
    }
  }

  if (route.stops.length === 0) return <p>{t('assign.needStops')}</p>;
  const count = assigned ? Object.keys(assigned).length : 0;
  return (
    <section aria-label={t('assign.region', { name: route.name })} style={{ marginTop: 16 }}>
      <h3>{t('assign.title', { name: route.name, n: count })}</h3>
      <p role="alert" style={{ color: 'var(--bad)', minHeight: '1.25em' }}>{show(t, error)}</p>
      {loadFailed ? <p><button type="button" onClick={() => { setError(null); setAttempt(a => a + 1); }}>{t('action.retry')}</button></p> : !assigned ? <p>{t('status.loading')}</p> : students.length === 0 ? <p>{t('assign.noStudents')}</p> : (
        <>
          <p>
            <label>{t('assign.find')} <input value={filter} onChange={e => setFilter(e.target.value)} /></label>{' '}
            <label>{t('assign.setAll', { n: shown.length })}{' '}
              <select value={bulkStop} onChange={e => setBulkStop(e.target.value)}>
                <option value="">{t('routes.chooseStop')}</option>
                {route.stops.map(stop => <option key={stop.id} value={stop.id}>{stop.name}</option>)}
              </select>
            </label>{' '}
            <button type="button" onClick={() => void setAllShown()} disabled={!bulkStop || shown.length === 0 || saving !== null}>{t('action.apply')}</button>
          </p>
          <table>
            <thead><tr><th>{t('assign.rollNo')}</th><th>{t('attendance.student')}</th><th>{t('assign.stop')}</th></tr></thead>
            <tbody>
              {shown.map(s => (
                <tr key={s.studentId}>
                  <td>{s.rosterNumber}</td>
                  <td>{studentName(s) ?? '-'}</td>
                  <td>
                    <select aria-label={t('assign.stopFor', { who: studentName(s) ?? t('student.roll', { roll: s.rosterNumber }) })} value={assigned[s.studentId] ?? ''} disabled={saving !== null}
                      onChange={e => void change(s.studentId, e.target.value)}>
                      <option value="">{t('assign.notOnRoute')}</option>
                      {route.stops.map(stop => <option key={stop.id} value={stop.id}>{stop.name}</option>)}
                    </select>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </>
      )}
    </section>
  );
}
