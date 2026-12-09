// Vehicles and tracking devices (#94). Hardware is optional: a school without trackers never
// needs this panel, and trips default to the crew phone. A device secret is shown once.
import { useEffect, useState } from 'react';
import { addDevice, ApiError, listVehicles, putVehicle, revokeDevice, type DeviceKind, type FleetDevice, type Identity, type Vehicle } from './api.ts';

const KIND_LABEL: Record<DeviceKind, string> = {
  ais140: 'AIS-140 tracker',
  vendor_feed: 'Vendor feed (e.g. Fleettrack)',
  other: 'Other tracker',
};
const errorText = (e: unknown) =>
  e instanceof ApiError ? ((e.body as { error?: string } | null)?.error ?? `Request failed (${e.status})`) : String(e instanceof Error ? e.message : e);

// "Last heard 2 min ago" for an active unit. A unit silent for over 10 minutes is flagged.
export function seenText(device: FleetDevice, now: number): { text: string; warn: boolean } {
  if (device.revokedAt) return { text: `Revoked ${new Date(device.revokedAt).toLocaleDateString()}`, warn: false };
  if (!device.lastSeenAt) return { text: 'Never heard from', warn: true };
  const minutes = Math.floor((now - Date.parse(device.lastSeenAt)) / 60_000);
  const ago = minutes < 1 ? 'just now' : minutes < 60 ? `${minutes} min ago` : minutes < 48 * 60 ? `${Math.floor(minutes / 60)} h ago` : `${Math.floor(minutes / 1440)} days ago`;
  return { text: `Last heard ${ago}`, warn: minutes > 10 };
}

export const hasActiveDevice = (v: Vehicle) => v.devices.some(d => !d.revokedAt);

export function FleetPanel({ identity, onVehicles }: { identity: Identity; onVehicles?: (vehicles: Vehicle[]) => void }) {
  const [vehicles, setVehicles] = useState<Vehicle[] | null>(null);
  const [registration, setRegistration] = useState('');
  const [secret, setSecret] = useState<{ deviceId: string; value: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');

  async function load() {
    try {
      const list = await listVehicles(identity);
      setVehicles(list);
      onVehicles?.(list);
    } catch (e) {
      setError(errorText(e));
    }
  }
  useEffect(() => { void load(); }, [identity.school, identity.user]); // eslint-disable-line react-hooks/exhaustive-deps

  async function run(action: () => Promise<string | void>) {
    setBusy(true); setError(''); setMessage('');
    try {
      const done = await action();
      if (done) setMessage(done);
      await load();
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <section aria-label="Vehicles and trackers" style={{ marginTop: 32 }}>
      <h2>Vehicles and trackers</h2>
      <p style={{ color: '#6b7280', margin: '4px 0' }}>Optional. Trips use the crew phone's GPS unless you choose a bus tracker when publishing.</p>
      <p role="alert" style={{ color: '#b91c1c', minHeight: '1.25em', margin: '8px 0' }}>{error}</p>
      <p role="status" style={{ color: '#065f46', minHeight: '1.25em', margin: '8px 0' }}>{message}</p>

      {secret && (
        <div role="alert" style={{ border: '2px solid #92400e', borderRadius: 8, padding: 12, margin: '8px 0', background: '#fffbeb' }}>
          <p style={{ margin: 0 }}><strong>Device secret for {secret.deviceId}.</strong> This is shown once. Give it to whoever sets up the feed; it cannot be shown again.</p>
          <p><code aria-label="Device secret" style={{ userSelect: 'all', wordBreak: 'break-all' }}>{secret.value}</code></p>
          <button type="button" onClick={() => void navigator.clipboard?.writeText(secret.value)}>Copy</button>{' '}
          <button type="button" onClick={() => setSecret(null)}>I have saved it</button>
        </div>
      )}

      <form aria-label="Add a vehicle" onSubmit={e => {
        e.preventDefault();
        const reg = registration.trim();
        if (!reg) return;
        void run(async () => { await putVehicle(identity, crypto.randomUUID(), reg); setRegistration(''); return `Added ${reg.toUpperCase()}.`; });
      }}>
        <label>Registration number <input value={registration} onChange={e => setRegistration(e.target.value)} placeholder="DL01AB1234" maxLength={20} /></label>{' '}
        <button type="submit" disabled={busy || !registration.trim()}>Add vehicle</button>
      </form>

      {vehicles && vehicles.length === 0 && <p>No vehicles yet.</p>}
      {vehicles?.map(v => <VehicleRow key={v.id} vehicle={v} busy={busy} run={run} identity={identity} onSecret={setSecret} />)}
    </section>
  );
}

function VehicleRow({ vehicle, busy, run, identity, onSecret }: {
  vehicle: Vehicle; busy: boolean; identity: Identity;
  run: (action: () => Promise<string | void>) => Promise<void>;
  onSecret: (s: { deviceId: string; value: string }) => void;
}) {
  const [kind, setKind] = useState<DeviceKind>('ais140');
  const [deviceId, setDeviceId] = useState('');
  const [editing, setEditing] = useState(false);
  const [reg, setReg] = useState(vehicle.registration);
  const now = Date.now();
  const idProblem = kind === 'ais140' && deviceId && !/^\d{15}$/.test(deviceId.trim()) ? 'An AIS-140 tracker id is its 15-digit IMEI.' : '';

  return (
    <div style={{ border: '1px solid #e5e7eb', borderRadius: 10, padding: 12, marginTop: 12 }}>
      {editing ? (
        <form aria-label={`Edit ${vehicle.registration}`} onSubmit={e => {
          e.preventDefault();
          void run(async () => { await putVehicle(identity, vehicle.id, reg); setEditing(false); return `Updated to ${reg.trim().toUpperCase()}.`; });
        }}>
          <label>Registration number <input value={reg} onChange={e => setReg(e.target.value)} maxLength={20} /></label>{' '}
          <button type="submit" disabled={busy}>Save</button>{' '}
          <button type="button" onClick={() => { setEditing(false); setReg(vehicle.registration); }}>Cancel</button>
        </form>
      ) : (
        <h3 style={{ margin: 0 }}>{vehicle.registration}{' '}
          <button type="button" onClick={() => setEditing(true)} aria-label={`Edit ${vehicle.registration}`}>Edit</button>
        </h3>
      )}

      {vehicle.devices.length === 0 ? <p>No tracker. Trips for this bus use the crew phone.</p> : (
        <ul aria-label={`Trackers on ${vehicle.registration}`}>
          {vehicle.devices.map(d => {
            const seen = seenText(d, now);
            return (
              <li key={d.id} style={{ color: d.revokedAt ? '#6b7280' : undefined }}>
                {KIND_LABEL[d.kind]} {d.id}: <span style={{ color: seen.warn ? '#92400e' : undefined }}>{seen.text}</span>
                {!d.revokedAt && <>{' '}
                  <button type="button" disabled={busy} aria-label={`Revoke ${d.id}`} onClick={() => {
                    if (!window.confirm(`Revoke ${d.id}? It is refused immediately, and this id cannot be added again.`)) return;
                    void run(async () => { await revokeDevice(identity, vehicle.id, d.id); return `Revoked ${d.id}.`; });
                  }}>Revoke</button>
                </>}
              </li>
            );
          })}
        </ul>
      )}

      <form aria-label={`Add a tracker to ${vehicle.registration}`} onSubmit={e => {
        e.preventDefault();
        const id = deviceId.trim();
        if (!id || idProblem) return;
        void run(async () => {
          const result = await addDevice(identity, vehicle.id, id, kind);
          setDeviceId('');
          if (result.secret) onSecret({ deviceId: id, value: result.secret });
          return `Added ${KIND_LABEL[kind]} ${id} to ${vehicle.registration}.`;
        });
      }}>
        <label>Tracker type{' '}
          <select value={kind} onChange={e => setKind(e.target.value as DeviceKind)}>
            {(Object.keys(KIND_LABEL) as DeviceKind[]).map(k => <option key={k} value={k}>{KIND_LABEL[k]}</option>)}
          </select>
        </label>{' '}
        <label>{kind === 'ais140' ? 'IMEI (15 digits, printed on the unit)' : 'Device id'}{' '}
          <input value={deviceId} onChange={e => setDeviceId(e.target.value)} maxLength={100} aria-invalid={!!idProblem} />
        </label>{' '}
        <button type="submit" disabled={busy || !deviceId.trim() || !!idProblem}>Add tracker</button>
        {idProblem && <span style={{ color: '#b91c1c', marginLeft: 8 }}>{idProblem}</span>}
      </form>
    </div>
  );
}
