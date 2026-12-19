// Vehicles and tracking devices (#94). Hardware is optional: a school without trackers never
// needs this panel, and trips default to the crew phone. A device secret is shown once.
import { useEffect, useState } from 'react';
import { addDevice, listVehicles, ops, putVehicle, revokeDevice, type DeviceKind, type FleetDevice, type Identity, type Route, type Service, type Vehicle } from './api.ts';
import { Maintenance } from './PlanningPanels.tsx';
import { Papers } from './Files.tsx';
import { useLang } from './lang.tsx';
import { errorMsg, msg, show, type Msg } from './messages.ts';
import { locale, type Lang } from '../../../packages/i18n/src/index.ts';
import { adminT, type AdminKey } from '../../../packages/i18n/src/admin.ts';

const KIND_LABEL: Record<DeviceKind, AdminKey> = {
  ais140: 'fleet.kind.ais140',
  vendor_feed: 'fleet.kind.vendor',
  other: 'fleet.kind.other',
};

// "Last heard 2 min ago" for an active unit. A unit silent for over 10 minutes is flagged.
export function seenText(device: FleetDevice, now: number, lang: Lang = 'en'): { text: string; warn: boolean } {
  const t = adminT(lang);
  if (device.revokedAt) return { text: t('fleet.seen.revoked', { date: new Date(device.revokedAt).toLocaleDateString(locale(lang)) }), warn: false };
  if (!device.activatedAt) return { text: t('fleet.seen.pending'), warn: false };
  if (!device.lastSeenAt) return { text: t('fleet.seen.never'), warn: true };
  const minutes = Math.floor((now - Date.parse(device.lastSeenAt)) / 60_000);
  const text = minutes < 1 ? t('fleet.seen.justNow')
    : minutes < 60 ? t('fleet.seen.minutes', { n: minutes })
      : minutes < 48 * 60 ? t('fleet.seen.hours', { n: Math.floor(minutes / 60) })
        : t('fleet.seen.days', { n: Math.floor(minutes / 1440) });
  return { text, warn: minutes > 10 };
}

// Units the server flags as silent during a running trip (#98), with their bus.
export const silentDevices = (vehicles: Vehicle[]) =>
  vehicles.flatMap(v => v.devices.filter(d => d.silentOnTrip).map(d => ({ id: d.id, registration: v.registration })));

// A running tracker trip on this bus has nothing to follow: no working unit left, or every one silent.
export const trackersLost = (v: Vehicle): boolean => v.devices.filter(d => !d.revokedAt && d.activatedAt).every(d => d.silentOnTrip);

// A bus can be a trip source only with a confirmed, unrevoked unit.
export const hasActiveDevice = (v: Vehicle) => v.devices.some(d => !d.revokedAt && d.activatedAt);

export function FleetPanel({ identity, routes = [], onVehicles }: { identity: Identity; routes?: Route[]; onVehicles?: (vehicles: Vehicle[]) => void }) {
  const { t } = useLang();
  const [vehicles, setVehicles] = useState<Vehicle[] | null>(null);
  const [services, setServices] = useState<Service[]>([]);
  const loadServices = () => { ops.listServices(identity).then(setServices, () => {}); };
  useEffect(() => { setServices([]); loadServices(); }, [identity]); // eslint-disable-line react-hooks/exhaustive-deps
  const [registration, setRegistration] = useState('');
  const [secret, setSecret] = useState<{ deviceId: string; registration: string; value: string } | null>(null);
  const [copied, setCopied] = useState<'no' | 'yes' | 'failed'>('no');
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<Msg | null>(null);
  const [error, setError] = useState<Msg | null>(null);

  async function load() {
    try {
      const list = await listVehicles(identity);
      setVehicles(list);
      onVehicles?.(list);
    } catch (e) {
      setError(errorMsg(e));
    }
  }
  useEffect(() => {
    void load();
    // Device health changes while trips run, so check again every minute.
    const timer = setInterval(() => { void load(); }, 60_000);
    return () => clearInterval(timer);
  }, [identity.school, identity.user]); // eslint-disable-line react-hooks/exhaustive-deps

  // conflict: what a 409 means for this action.
  async function run(action: () => Promise<Msg | void>, conflict?: AdminKey) {
    setBusy(true); setError(null); setMessage(null);
    try {
      const done = await action();
      if (done) setMessage(done);
      await load();
    } catch (e) {
      setError(errorMsg(e, conflict));
    } finally {
      setBusy(false);
    }
  }

  return (
    <section aria-label={t('fleet.region')} style={{ marginTop: 32 }}>
      <h2>{t('fleet.title')}</h2>
      <p style={{ color: 'var(--muted)', margin: '4px 0' }}>{t('fleet.intro')}</p>
      <p role="alert" style={{ color: 'var(--bad)', minHeight: '1.25em', margin: '8px 0' }}>{show(t, error)}</p>
      <p role="status" style={{ color: 'var(--ok)', minHeight: '1.25em', margin: '8px 0' }}>{show(t, message)}</p>
      {vehicles && silentDevices(vehicles).map(d => (
        <p key={d.id} role="alert" className="flag">
          {t('fleet.silent', { id: d.id, reg: d.registration })}
        </p>
      ))}

      {secret && (
        <div role="alert" style={{ border: '2px solid var(--warn)', borderRadius: 8, padding: 12, margin: '8px 0', background: 'var(--warn-bg)' }}>
          <p style={{ margin: 0 }}><strong>{t('fleet.secret.title', { id: secret.deviceId, bus: secret.registration })}</strong> {t('fleet.secret.body')}</p>
          <p><code aria-label={t('fleet.secret.label')} style={{ userSelect: 'all', wordBreak: 'break-all' }}>{secret.value}</code></p>
          <button type="button" onClick={() => {
            const done = navigator.clipboard?.writeText(secret.value);
            if (!done) { setCopied('failed'); return; }
            done.then(() => setCopied('yes'), () => setCopied('failed'));
          }}>{t('fleet.secret.copy')}</button>{' '}
          <button type="button" onClick={() => {
            if (copied !== 'yes' && !window.confirm(t('fleet.secret.confirmClose'))) return;
            setSecret(null); setCopied('no');
          }}>{t('fleet.secret.saved')}</button>
          <span role="status" style={{ marginLeft: 8 }}>{copied === 'yes' ? t('fleet.secret.copied') : copied === 'failed' ? t('fleet.secret.copyFailed') : ''}</span>
        </div>
      )}

      <form aria-label={t('fleet.addVehicle.form')} onSubmit={e => {
        e.preventDefault();
        const reg = registration.trim();
        if (!reg) return;
        void run(async () => { await putVehicle(identity, crypto.randomUUID(), reg); setRegistration(''); return msg('fleet.added', { reg: reg.toUpperCase() }); }, 'fleet.duplicateRegistration');
      }}>
        <label>{t('fleet.registration')} <input value={registration} onChange={e => setRegistration(e.target.value)} placeholder="DL01AB1234" maxLength={20} /></label>{' '}
        <button type="submit" disabled={busy || !registration.trim()}>{t('fleet.addVehicle')}</button>
      </form>

      {vehicles && vehicles.length === 0 && <p>{t('fleet.none')}</p>}
      {vehicles?.map(v => <VehicleRow key={v.id} services={services} onServices={loadServices} vehicle={v} routes={routes} busy={busy} run={run} identity={identity} onSecret={setSecret} />)}
    </section>
  );
}

function VehicleRow({ services, onServices, vehicle, routes, busy, run, identity, onSecret }: {
  services: Service[]; onServices: () => void; vehicle: Vehicle; routes: Route[]; busy: boolean; identity: Identity;
  run: (action: () => Promise<Msg | void>, conflict?: AdminKey) => Promise<void>;
  onSecret: (s: { deviceId: string; registration: string; value: string }) => void;
}) {
  const { lang, t } = useLang();
  const [kind, setKind] = useState<DeviceKind>('ais140');
  const [deviceId, setDeviceId] = useState('');
  const [editing, setEditing] = useState(false);
  const [reg, setReg] = useState(vehicle.registration);
  const [seats, setSeats] = useState(''), [routeId, setRouteId] = useState(''), [active, setActive] = useState(true);
  const inUse = vehicle.active !== false;
  // The boxes start from the saved record each time, as the list refreshes while the row is closed.
  const edit = () => { setReg(vehicle.registration); setSeats(String(vehicle.capacity ?? '')); setRouteId(vehicle.routeId ?? ''); setActive(inUse); setEditing(true); };
  const now = Date.now();
  const idProblem = kind === 'ais140' && deviceId && !/^\d{15}$/.test(deviceId.trim()) ? t('fleet.imeiProblem') : '';

  return (
    <div className="bus-row">
      {editing ? (
        <form aria-label={t('fleet.edit', { reg: vehicle.registration })} onSubmit={e => {
          e.preventDefault();
          void run(async () => { await putVehicle(identity, vehicle.id, reg, { capacity: seats ? Number(seats) : null, routeId: routeId || null, active }); setEditing(false); return msg('fleet.updated', { reg: reg.trim().toUpperCase() }); }, 'fleet.duplicateRegistration');
        }}>
          <label>{t('fleet.registration')} <input value={reg} onChange={e => setReg(e.target.value)} maxLength={20} /></label>{' '}
          <label>{t('fleet.capacity')} <input type="number" min={1} max={100} value={seats} onChange={e => setSeats(e.target.value)} /></label>{' '}
          <label>{t('fleet.route')} <select value={routeId} onChange={e => setRouteId(e.target.value)}><option value="">{t('fleet.noRoute')}</option>{routes.map(r => <option key={r.id} value={r.id}>{r.name}</option>)}</select></label>{' '}
          <label>{t('board.status')} <select value={active ? 'yes' : 'no'} onChange={e => setActive(e.target.value === 'yes')}><option value="yes">{t('fleet.inUse')}</option><option value="no">{t('fleet.outOfUse')}</option></select></label>{' '}
          <button type="submit" disabled={busy}>{t('action.save')}</button>{' '}
          <button type="button" onClick={() => setEditing(false)}>{t('action.cancel')}</button>
        </form>
      ) : (
        <h3 style={{ margin: 0 }}>{vehicle.registration}{' '}
          <button type="button" onClick={edit} aria-label={t('fleet.edit', { reg: vehicle.registration })}>{t('action.edit')}</button>
          <small className="muted">{[vehicle.capacity && t('fleet.seats', { n: vehicle.capacity }), routes.find(r => r.id === vehicle.routeId)?.name, !inUse && t('fleet.outOfUse')].filter(Boolean).join(', ')}</small>
        </h3>
      )}

      {vehicle.devices.length === 0 ? <p>{t('fleet.noTracker')}</p> : (
        <ul aria-label={t('fleet.trackersOn', { reg: vehicle.registration })}>
          {vehicle.devices.map(d => {
            const seen = seenText(d, now, lang);
            return (
              <li key={d.id} style={{ color: d.revokedAt ? 'var(--muted)' : undefined }}>
                {t('fleet.deviceLabel', { kind: t(KIND_LABEL[d.kind]), id: d.id })}: <span style={{ color: seen.warn ? 'var(--warn)' : undefined }}>{seen.text}</span>
                {!d.revokedAt && <>{' '}
                  <button type="button" disabled={busy} aria-label={t('fleet.revokeLabel', { id: d.id })} onClick={() => {
                    if (!window.confirm(t('fleet.revokeConfirm', { id: d.id }))) return;
                    void run(async () => { await revokeDevice(identity, vehicle.id, d.id); return msg('fleet.revoked', { id: d.id }); });
                  }}>{t('fleet.revoke')}</button>
                </>}
              </li>
            );
          })}
        </ul>
      )}

      <Papers identity={identity} kind="vehicle" ownerId={vehicle.id} name={vehicle.registration} />
      <Maintenance identity={identity} vehicleId={vehicle.id} services={services} onSaved={onServices} />
      <details>
      <summary>{t('fleet.addTracker')}</summary>
      <form aria-label={t('fleet.addTracker.form', { reg: vehicle.registration })} onSubmit={e => {
        e.preventDefault();
        const id = deviceId.trim();
        if (!id || idProblem) return;
        void run(async () => {
          const result = await addDevice(identity, vehicle.id, id, kind);
          setDeviceId('');
          if (result.secret) onSecret({ deviceId: id, registration: vehicle.registration, value: result.secret });
          if (kind === 'ais140') return msg('fleet.addedAis', { id });
          return msg('fleet.addedTracker', { id, reg: vehicle.registration });
        }, 'fleet.deviceRefused');
      }}>
        <label>{t('fleet.trackerType')}{' '}
          <select value={kind} onChange={e => setKind(e.target.value as DeviceKind)}>
            {(Object.keys(KIND_LABEL) as DeviceKind[]).map(k => <option key={k} value={k}>{t(KIND_LABEL[k])}</option>)}
          </select>
        </label>{' '}
        <span style={{ color: 'var(--muted)' }}>{kind === 'vendor_feed' ? t('fleet.hint.vendor') : kind === 'ais140' ? t('fleet.hint.ais140') : ''}</span>{' '}
        <label>{t(kind === 'ais140' ? 'fleet.imei' : 'fleet.deviceId')}{' '}
          <input value={deviceId} onChange={e => setDeviceId(e.target.value)} maxLength={100} aria-invalid={!!idProblem} />
        </label>{' '}
        <button type="submit" disabled={busy || !deviceId.trim() || !!idProblem}>{t('fleet.addTracker')}</button>
        {idProblem && <span style={{ color: 'var(--bad)', marginLeft: 8 }}>{idProblem}</span>}
      </form>
      </details>
    </div>
  );
}
