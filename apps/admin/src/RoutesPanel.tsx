// Routes and stops for the dispatcher: create, edit, reorder, copy as the return leg, delete,
// and put students on stops. Every save sends the version it loaded; a 409 asks for a reload
// instead of overwriting someone else's edit.
import { useEffect, useState } from 'react';
import {
  ApiError, assignStudent, deleteRoute, listAssignments, listRoutes, putAssignments, putRoute, unassignStudent,
  type Identity, type Route, type StopAssignment, type Student,
} from './api.ts';
import { emptyDraft, move, newId, reversedCopy, toDraft, toStops, type Draft } from './routes-model.ts';

type Stranded = { studentId: string; stopId: string }[];
const errorText = (e: unknown) =>
  e instanceof ApiError ? ((e.body as { error?: string } | null)?.error ?? `Request failed (${e.status})`) : String(e instanceof Error ? e.message : e);

export function RoutesPanel({ identity, students, onRoutes }: { identity: Identity; students: Student[]; onRoutes?: (routes: Route[]) => void }) {
  const [routes, setRoutes] = useState<Route[] | null>(null);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [stranded, setStranded] = useState<Stranded | null>(null);
  const [reassign, setReassign] = useState<Record<string, string>>({});
  const [stale, setStale] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');

  async function load(selectId?: string) {
    setError('');
    try {
      const list = await listRoutes(identity);
      setRoutes(list);
      onRoutes?.(list);
      const pick = list.find(r => r.id === selectId);
      if (pick) setDraft(toDraft(pick));
    } catch (e) {
      setError(errorText(e));
    }
  }
  useEffect(() => { void load(); }, [identity.school, identity.user]); // eslint-disable-line react-hooks/exhaustive-deps

  function open(next: Draft) {
    setDraft(next); setStranded(null); setReassign({}); setStale(false); setMessage(''); setError('');
  }

  async function save(copyAssignmentsFrom?: string, target: Draft | null = draft) {
    if (!target || busy) return;
    const checked = toStops(target);
    if ('problem' in checked) { setError(checked.problem); return; }
    setBusy(true); setError(''); setMessage('');
    try {
      const saved = await putRoute(identity, target.id, {
        name: target.name.trim(), stops: checked.stops, version: target.version,
        reassign: target === draft && Object.keys(reassign).length ? reassign : undefined,
      });
      if (copyAssignmentsFrom) {
        const copied = await listAssignments(identity, copyAssignmentsFrom);
        if (copied.length) await putAssignments(identity, saved.id, copied);
      }
      setStranded(null); setReassign({});
      setMessage(`Saved ${saved.name}.`);
      await load(saved.id);
    } catch (e) {
      if (e instanceof ApiError && e.status === 409) {
        const students = (e.body as { students?: Stranded } | null)?.students;
        if (students?.length) setStranded(students);
        else setStale(true);
      }
      setError(errorText(e));
    } finally {
      setBusy(false);
    }
  }

  async function copyReturn(route: Route) {
    const copy = reversedCopy(route);
    open(copy);
    await save(route.id, copy);
  }

  async function remove(route: Route) {
    if (!window.confirm(`Delete route ${route.name}? Past trips keep their record.`)) return;
    setBusy(true); setError(''); setMessage('');
    try {
      const outcome = await deleteRoute(identity, route.id);
      setMessage(outcome.archived ? `${route.name} is archived (it has trip history).` : `${route.name} deleted.`);
      if (draft?.id === route.id) setDraft(null);
      await load();
    } catch (e) {
      const students = e instanceof ApiError ? (e.body as { students?: Stranded } | null)?.students : undefined;
      setError(students?.length ? `Move these students off ${route.name} first: ${students.map(s => s.studentId).join(', ')}.` : errorText(e));
    } finally {
      setBusy(false);
    }
  }

  const edit = (patch: Partial<Draft>) => draft && setDraft({ ...draft, ...patch });
  const editStop = (i: number, patch: Partial<Draft['stops'][number]>) =>
    draft && setDraft({ ...draft, stops: draft.stops.map((s, j) => (j === i ? { ...s, ...patch } : s)) });
  const remaining = draft?.stops.filter(s => s.name.trim()) ?? [];
  const removedStops = [...new Set((stranded ?? []).map(s => s.stopId))];
  const saved = draft ? routes?.some(r => r.id === draft.id) : false;

  return (
    <section aria-label="Routes and stops" style={{ marginTop: 32 }}>
      <h2>Routes and stops</h2>
      <p role="alert" style={{ color: '#b91c1c', minHeight: '1.25em', margin: '8px 0' }}>{error}</p>
      <p role="status" style={{ color: '#065f46', minHeight: '1.25em', margin: '8px 0' }}>{message}</p>
      {stale && <p><button type="button" onClick={() => { setStale(false); void load(draft?.id); }}>Reload the latest version</button> (your unsaved edits will be lost)</p>}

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
          <ol aria-label="Stops in order" style={{ paddingLeft: 18 }}>
            {draft.stops.map((s, i) => (
              <li key={s.id} style={{ margin: '6px 0' }}>
                <label>Stop name <input value={s.name} onChange={e => editStop(i, { name: e.target.value })} maxLength={120} /></label>{' '}
                <label>Location <input value={s.location} onChange={e => editStop(i, { location: e.target.value })} placeholder="28.6139, 77.2090" /></label>{' '}
                <button type="button" onClick={() => edit({ stops: move(draft.stops, i, i - 1) })} disabled={i === 0} aria-label={`Move ${s.name || `stop ${i + 1}`} up`}>Up</button>{' '}
                <button type="button" onClick={() => edit({ stops: move(draft.stops, i, i + 1) })} disabled={i === draft.stops.length - 1} aria-label={`Move ${s.name || `stop ${i + 1}`} down`}>Down</button>{' '}
                <button type="button" onClick={() => edit({ stops: draft.stops.filter((_, j) => j !== i) })} aria-label={`Remove ${s.name || `stop ${i + 1}`}`}>Remove</button>
              </li>
            ))}
          </ol>
          <button type="button" onClick={() => edit({ stops: [...draft.stops, { id: newId(), name: '', location: '' }] })} disabled={draft.stops.length >= 100}>Add stop</button>

          {stranded && (
            <fieldset style={{ marginTop: 12 }}>
              <legend>Students are on stops you removed. Choose where they go:</legend>
              {removedStops.map(stopId => (
                <p key={stopId}>
                  <label>{stranded.filter(s => s.stopId === stopId).map(s => s.studentId).join(', ')} move to{' '}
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
            <button type="submit" disabled={busy || (!!stranded && removedStops.some(id => !reassign[id]))}>{busy ? 'Saving…' : 'Save route'}</button>{' '}
            <button type="button" onClick={() => setDraft(null)}>Close</button>
          </p>
        </form>
      )}

      {draft && saved && <Assignments identity={identity} route={routes!.find(r => r.id === draft.id)!} students={students} />}
    </section>
  );
}

// Which stop each student boards at on this route. Changes save immediately, one student at a time.
function Assignments({ identity, route, students }: { identity: Identity; route: Route; students: Student[] }) {
  const [assigned, setAssigned] = useState<Record<string, string> | null>(null);
  const [error, setError] = useState('');
  const [saving, setSaving] = useState<string | null>(null);
  useEffect(() => {
    let live = true;
    setAssigned(null);
    listAssignments(identity, route.id).then(
      list => { if (live) setAssigned(Object.fromEntries(list.map((a: StopAssignment) => [a.studentId, a.stopId]))); },
      e => { if (live) setError(errorText(e)); },
    );
    return () => { live = false; };
  }, [route.id, route.version]); // eslint-disable-line react-hooks/exhaustive-deps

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

  if (route.stops.length === 0) return <p>Add stops and save before assigning students.</p>;
  return (
    <section aria-label={`Students on ${route.name}`} style={{ marginTop: 16 }}>
      <h3>Students on {route.name}</h3>
      <p role="alert" style={{ color: '#b91c1c', minHeight: '1.25em' }}>{error}</p>
      {!assigned ? <p>Loading…</p> : students.length === 0 ? <p>No students in this school yet.</p> : (
        <table>
          <thead><tr><th>Student</th><th>Stop</th></tr></thead>
          <tbody>
            {students.map(s => (
              <tr key={s.studentId}>
                <td>{s.studentId} (#{s.rosterNumber})</td>
                <td>
                  <select aria-label={`Stop for ${s.studentId}`} value={assigned[s.studentId] ?? ''} disabled={saving === s.studentId}
                    onChange={e => void change(s.studentId, e.target.value)}>
                    <option value="">Not on this route</option>
                    {route.stops.map(stop => <option key={stop.id} value={stop.id}>{stop.name}</option>)}
                  </select>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </section>
  );
}
