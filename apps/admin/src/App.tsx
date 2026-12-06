import { useState, type FormEvent } from 'react';
import { listTrips, publishTrip, type Identity, type TripRow } from './api.ts';

const STATUS_LABEL: Record<TripRow['status'], string> = {
  scheduled: 'Scheduled',
  active: 'Active',
  completed: 'Completed',
};

export function App() {
  // Dev identity. The hosted build replaces this with a real Clerk session.
  const [identity, setIdentity] = useState<Identity>({ school: 'school-a', user: 'dispatcher-a', role: 'dispatcher' });
  const [serviceDate, setServiceDate] = useState('2026-11-28');
  const [crewId, setCrewId] = useState('crew-a');
  const [studentIds, setStudentIds] = useState('student-a');
  const [message, setMessage] = useState<string | null>(null);
  const [trips, setTrips] = useState<TripRow[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function onPublish(event: FormEvent) {
    event.preventDefault();
    setMessage(null);
    setError(null);
    const students = studentIds.split(',').map(s => s.trim()).filter(Boolean);
    const result = await publishTrip(identity, { tripId: crypto.randomUUID(), serviceDate, crewId, studentIds: students });
    if (result.status === 201) setMessage(`Published trip ${result.body.tripId} (confirmed).`);
    else if (result.status === 200) setMessage(`Identical trip already published (${result.body.tripId}).`);
    else setError(result.body.error ?? `Publish failed (${result.status}).`);
    await loadBoard();
  }

  async function loadBoard() {
    setError(null);
    try {
      setTrips(await listTrips(identity, serviceDate));
    } catch (loadError) {
      setError(String(loadError instanceof Error ? loadError.message : loadError));
    }
  }

  return (
    <main style={{ fontFamily: 'system-ui, sans-serif', maxWidth: 720, margin: '0 auto', padding: 24 }}>
      <h1>Traqbus Admin</h1>

      <section aria-label="Dev identity" style={{ background: '#f3f4f6', padding: 12, borderRadius: 8, marginBottom: 20 }}>
        <strong>Dev sign-in</strong> (fixture) —{' '}
        <label>school <input value={identity.school} onChange={e => setIdentity({ ...identity, school: e.target.value })} /></label>{' '}
        <label>user <input value={identity.user} onChange={e => setIdentity({ ...identity, user: e.target.value })} /></label>{' '}
        <label>role{' '}
          <select value={identity.role} onChange={e => setIdentity({ ...identity, role: e.target.value as Identity['role'] })}>
            <option value="dispatcher">dispatcher</option>
            <option value="crew">crew</option>
            <option value="guardian">guardian</option>
          </select>
        </label>
      </section>

      <section aria-label="Publish a dated trip">
        <h2>Publish a dated trip</h2>
        <form onSubmit={onPublish}>
          <label>Service date <input type="date" value={serviceDate} onChange={e => setServiceDate(e.target.value)} required /></label>{' '}
          <label>Crew <input value={crewId} onChange={e => setCrewId(e.target.value)} required /></label>{' '}
          <label>Students <input value={studentIds} onChange={e => setStudentIds(e.target.value)} required /></label>{' '}
          <button type="submit">Publish</button>
        </form>
        {message && <p role="status" style={{ color: '#065f46' }}>{message}</p>}
      </section>

      <section aria-label="Trip board" style={{ marginTop: 24 }}>
        <h2>Trips on {serviceDate} <button type="button" onClick={loadBoard}>Refresh</button></h2>
        {error && <p role="alert" style={{ color: '#b91c1c' }}>{error}</p>}
        {trips && trips.length === 0 && <p>No trips published for this date.</p>}
        {trips && trips.length > 0 && (
          <table>
            <thead><tr><th>Trip</th><th>Status</th><th>Students</th></tr></thead>
            <tbody>
              {trips.map(trip => (
                <tr key={trip.tripId}>
                  <td>{trip.tripId.slice(0, 8)}</td>
                  <td>{STATUS_LABEL[trip.status]}</td>
                  <td>{trip.studentIds.join(', ') || '—'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </section>
    </main>
  );
}
