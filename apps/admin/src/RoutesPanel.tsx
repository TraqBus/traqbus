// Routes and stops for the dispatcher: create, edit, reorder, copy as the return leg, delete,
// and put students on stops. Every save sends the version it loaded; a 409 asks for a reload
// instead of overwriting someone else's edit.
import { useEffect, useMemo, useRef, useState } from 'react';
import {
  ApiError, assignStudent, deleteRoute, listAssignments, listRoutes, putAssignments, putRoute, unassignStudent,
  type Identity, type Route, type StopAssignment, type Student,
} from './api.ts';
import { emptyDraft, move, newId, reversedCopy, toDraft, toStops, type Draft } from './routes-model.ts';

type Stranded = { studentId: string; stopId: string }[];
const errorText = (e: unknown) =>
  e instanceof ApiError ? ((e.body as { error?: string } | null)?.error ?? `Request failed (${e.status})`) : String(e instanceof Error ? e.message : e);
const studentsIn = (e: unknown) => (e instanceof ApiError ? (e.body as { students?: Stranded } | null)?.students : undefined);

export function RoutesPanel({ identity, students, onRoutes }: { identity: Identity; students: Student[]; onRoutes?: (routes: Route[]) => void }) {
  const [routes, setRoutes] = useState<Route[] | null>(null);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [dirty, setDirty] = useState(false);
  const [stranded, setStranded] = useState<Stranded | null>(null);
  const [reassign, setReassign] = useState<Record<string, string>>({});
  const [stale, setStale] = useState(false);
  const [busy, setBusy] = useState(false);
  const [focusStop, setFocusStop] = useState<string | null>(null);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const heading = useRef<HTMLHeadingElement>(null);
  const roll = useMemo(() => new Map(students.map(s => [s.studentId, s.rosterNumber])), [students]);
  const who = (ids: string[]) => ids.map(id => (roll.has(id) ? `roll ${roll.get(id)}` : id)).join(', ');

  // Returns the fresh list, or null if loading failed (the error is shown).
  async function load(): Promise<Route[] | null> {
    try {
      const list = await listRoutes(identity);
      setRoutes(list);
      onRoutes?.(list);
      return list;
    } catch (e) {
      setError(errorText(e));
      return null;
    }
  }
  useEffect(() => { void load(); }, [identity.school, identity.user]); // eslint-disable-line react-hooks/exhaustive-deps

  function open(next: Draft | null): boolean {
    if (dirty && !window.confirm('Discard your unsaved changes to this route?')) return false;
    setDraft(next); setDirty(false); setStranded(null); setReassign({}); setStale(false); setMessage(''); setError('');
    return true;
  }

  // After a conflict: take the server's current route, or close the editor if it is gone.
  async function reload() {
    setStale(false);
    const list = await load();
    if (!list || !draft) return;
    const current = list.find(r => r.id === draft.id);
    setDirty(false); setStranded(null); setReassign({});
    if (current) { setDraft(toDraft(current)); setError(''); setMessage('Loaded the latest version.'); }
    else { setDraft(null); setError('This route was deleted or archived by someone else.'); }
  }

  async function save() {
    if (!draft || busy) return;
    const checked = toStops(draft);
    if ('problem' in checked) { setError(checked.problem); return; }
    // Only send moves for stops still being removed, to stops that still exist.
    const keep = new Set(checked.stops.map(s => s.id));
    const moves = Object.fromEntries(Object.entries(reassign).filter(([from, to]) => !keep.has(from) && keep.has(to)));
    setBusy(true); setError(''); setMessage('');
    try {
      const saved = await putRoute(identity, draft.id, {
        name: draft.name.trim(), stops: checked.stops, version: draft.version,
        reassign: Object.keys(moves).length ? moves : undefined,
      });
      setStranded(null); setReassign({}); setDirty(false);
      setDraft(toDraft(saved));
      setMessage(`Saved ${saved.name}.`);
      await load();
    } catch (e) {
      const students = studentsIn(e);
      if (e instanceof ApiError && e.status === 409) {
        if (students?.length) setStranded(students);
        else setStale(true);
      }
      setError(students?.length ? `Students on removed stops: ${who(students.map(s => s.studentId))}. Choose where they go below.` : errorText(e));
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
      setMessage(`Created ${saved.name} with ${carried.length} students at the same stops, in reverse order. Check the stop order and each student's stop.`);
    } catch (e) {
      if (saved) { setDraft(toDraft(saved)); setError(`${saved.name} was created, but students were not copied (${errorText(e)}). Assign them below.`); }
      else { setDraft(null); setError(errorText(e)); }
    } finally {
      setBusy(false);
      await load();
    }
  }

  async function remove(route: Route) {
    if (!window.confirm(`Delete route ${route.name}? Past trips keep their record.`)) return;
    setBusy(true); setError(''); setMessage('');
    try {
      const outcome = await deleteRoute(identity, route.id);
      setMessage(outcome.archived ? `${route.name} is archived (it has trip history).` : `${route.name} deleted.`);
      if (draft?.id === route.id) { setDraft(null); setDirty(false); }
      await load();
    } catch (e) {
      const students = studentsIn(e);
      setError(students?.length ? `Move these students off ${route.name} first: ${who(students.map(s => s.studentId))}.` : errorText(e));
    } finally {
      setBusy(false);
      heading.current?.focus();
    }
  }

  const edit = (patch: Partial<Draft>) => { if (draft) { setDraft({ ...draft, ...patch }); setDirty(true); } };
  const editStop = (i: number, patch: Partial<Draft['stops'][number]>) =>
    draft && edit({ stops: draft.stops.map((s, j) => (j === i ? { ...s, ...patch } : s)) });
  const remaining = draft?.stops.filter(s => s.name.trim()) ?? [];
  const removedStops = [...new Set((stranded ?? []).map(s => s.stopId))];
  const savedRoute = draft ? routes?.find(r => r.id === draft.id) : undefined;

  return (
    <section aria-label="Routes and stops" style={{ marginTop: 32 }}>
      <h2 ref={heading} tabIndex={-1}>Routes and stops</h2>
      <p role="alert" style={{ color: '#b91c1c', minHeight: '1.25em', margin: '8px 0' }}>{error}</p>
      <p role="status" style={{ color: '#065f46', minHeight: '1.25em', margin: '8px 0' }}>{message}</p>
      {stale && <p><button type="button" onClick={() => void reload()}>Reload the latest version</button> (your unsaved edits will be lost)</p>}

      {routes && routes.length === 0 && <p>No routes yet.</p>}
      {routes && routes.length > 0 && (
        <ul aria-label="Routes" style={{ paddingLeft: 18 }}>
          {routes.map(r => (
            <li key={r.id} style={{ margin: '4px 0' }}>
              <strong>{r.name}</strong> ({r.stops.length} stops){' '}
              <button type="button" onClick={() => open(toDraft(r))} aria-label={`Edit ${r.name}`}>Edit</button>{' '}
              <button type="button" onClick={() => void copyReturn(r)} disabled={busy} aria-label={`Copy ${r.name} as the return route`}>Copy as return</button>{' '}
              <button type="button" onClick={() => void remove(r)} disabled={busy} aria-label={`Delete ${r.name}`}>Delete</button>
            </li>
          ))}
        </ul>
      )}
      <button type="button" onClick={() => open(emptyDraft())}>New route</button>

      {draft && (
        <form aria-label="Route editor" onSubmit={e => { e.preventDefault(); void save(); }}
          style={{ border: '1px solid #e5e7eb', borderRadius: 10, padding: 16, marginTop: 16 }}>
          <label>Route name <input value={draft.name} onChange={e => edit({ name: e.target.value })} maxLength={120} required /></label>
          <p style={{ color: '#6b7280', margin: '8px 0' }}>
            Location: in Google Maps, right-click the stop and click the numbers at the top of the menu to copy them, then paste here (for example 28.6139, 77.2090).
          </p>
          <ol aria-label="Stops in order" style={{ paddingLeft: 18 }}>
            {draft.stops.map((s, i) => (
              <li key={s.id} style={{ margin: '6px 0' }}>
                <label>Stop {i + 1} name <input value={s.name} onChange={e => editStop(i, { name: e.target.value })} maxLength={120} autoFocus={s.id === focusStop} /></label>{' '}
                <label>Stop {i + 1} location <input value={s.location} onChange={e => editStop(i, { location: e.target.value })} placeholder="28.6139, 77.2090" /></label>{' '}
                <button type="button" onClick={() => edit({ stops: move(draft.stops, i, i - 1) })} disabled={i === 0} aria-label={`Move stop ${i + 1} up`}>Up</button>{' '}
                <button type="button" onClick={() => edit({ stops: move(draft.stops, i, i + 1) })} disabled={i === draft.stops.length - 1} aria-label={`Move stop ${i + 1} down`}>Down</button>{' '}
                <button type="button" onClick={() => edit({ stops: draft.stops.filter((_, j) => j !== i) })} aria-label={`Remove stop ${i + 1}${s.name ? ` (${s.name})` : ''}`}>Remove</button>
              </li>
            ))}
          </ol>
          <button type="button" disabled={draft.stops.length >= 100}
            onClick={() => { const id = newId(); setFocusStop(id); edit({ stops: [...draft.stops, { id, name: '', location: '' }] }); }}>Add stop</button>

          {stranded && (
            <fieldset style={{ marginTop: 12 }}>
              <legend>Students are on stops you removed. Choose where they go:</legend>
              {removedStops.map(stopId => (
                <p key={stopId}>
                  <label>{who(stranded.filter(s => s.stopId === stopId).map(s => s.studentId))} move to{' '}
                    <select value={reassign[stopId] ?? ''} onChange={e => setReassign({ ...reassign, [stopId]: e.target.value })}>
                      <option value="">Choose a stop</option>
                      {remaining.map(s => <option key={s.id} value={s.id}>{s.name}</option>)}
                    </select>
                  </label>
                </p>
              ))}
            </fieldset>
          )}

          <p>
            <button type="submit" disabled={busy || (!!stranded && removedStops.some(id => !reassign[id] || !remaining.some(s => s.id === reassign[id])))}>{busy ? 'Saving…' : 'Save route'}</button>{' '}
            <button type="button" onClick={() => open(null)}>Close</button>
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
  const [assigned, setAssigned] = useState<Record<string, string> | null>(null);
  const [error, setError] = useState('');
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
      e => { if (live) { setLoadFailed(true); setError(`Could not load students on this route: ${errorText(e)}`); } },
    );
    return () => { live = false; };
  }, [route.id, route.version, attempt]); // eslint-disable-line react-hooks/exhaustive-deps

  const sorted = useMemo(() => [...students].sort((a, b) => a.rosterNumber.localeCompare(b.rosterNumber, undefined, { numeric: true })), [students]);
  const needle = filter.trim().toLowerCase();
  const shown = needle ? sorted.filter(s => s.rosterNumber.toLowerCase().includes(needle) || s.studentId.toLowerCase().includes(needle)) : sorted;

  async function change(studentId: string, stopId: string) {
    setSaving(studentId); setError('');
    try {
      if (stopId) await assignStudent(identity, route.id, studentId, stopId);
      else await unassignStudent(identity, route.id, studentId);
      setAssigned(a => {
        const next = { ...a };
        if (stopId) next[studentId] = stopId; else delete next[studentId];
        return next;
      });
    } catch (e) {
      setError(errorText(e));
    } finally {
      setSaving(null);
    }
  }

  async function setAllShown() {
    if (!bulkStop || shown.length === 0) return;
    const stopName = route.stops.find(s => s.id === bulkStop)?.name ?? bulkStop;
    if (!window.confirm(`Put ${shown.length} students on ${stopName}?`)) return;
    setSaving('*'); setError('');
    try {
      const current = toMap(await listAssignments(identity, route.id));
      for (const s of shown) current[s.studentId] = bulkStop;
      const list = Object.entries(current).map(([studentId, stopId]) => ({ studentId, stopId }));
      setAssigned(toMap(await putAssignments(identity, route.id, list)));
    } catch (e) {
      setError(errorText(e));
    } finally {
      setSaving(null);
    }
  }

  if (route.stops.length === 0) return <p>Add stops and save before assigning students.</p>;
  const count = assigned ? Object.keys(assigned).length : 0;
  return (
    <section aria-label={`Students on ${route.name}`} style={{ marginTop: 16 }}>
      <h3>Students on {route.name} ({count} assigned)</h3>
      <p role="alert" style={{ color: '#b91c1c', minHeight: '1.25em' }}>{error}</p>
      {loadFailed ? <p><button type="button" onClick={() => { setError(''); setAttempt(a => a + 1); }}>Retry</button></p> : !assigned ? <p>Loading…</p> : students.length === 0 ? <p>No students in this school yet.</p> : (
        <>
          <p>
            <label>Find by roll number <input value={filter} onChange={e => setFilter(e.target.value)} /></label>{' '}
            <label>Set all {shown.length} shown to{' '}
              <select value={bulkStop} onChange={e => setBulkStop(e.target.value)}>
                <option value="">Choose a stop</option>
                {route.stops.map(stop => <option key={stop.id} value={stop.id}>{stop.name}</option>)}
              </select>
            </label>{' '}
            <button type="button" onClick={() => void setAllShown()} disabled={!bulkStop || shown.length === 0 || saving !== null}>Apply</button>
          </p>
          <table>
            <thead><tr><th>Roll no.</th><th>Stop</th></tr></thead>
            <tbody>
              {shown.map(s => (
                <tr key={s.studentId}>
                  <td>{s.rosterNumber}</td>
                  <td>
                    <select aria-label={`Stop for roll ${s.rosterNumber}`} value={assigned[s.studentId] ?? ''} disabled={saving !== null}
                      onChange={e => void change(s.studentId, e.target.value)}>
                      <option value="">Not on this route</option>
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
