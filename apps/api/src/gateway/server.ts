import { createServer, type Server, type Socket } from 'node:net';
import { isValidPosition, MAX_BATCH, type Capture, type Device, type DeviceEvent, type Position } from '../devices/ingest.ts';
import { DEFAULT_PROFILE, parsePacket, type Ais140Profile } from './ais140.ts';
import { PacketFramer } from './framing.ts';

// The gateway writes through the same store as HTTPS device ingest, so every source lands in
// vehicle_positions and the rest of the system does not care how a position arrived.
export type GatewayStore = {
  findAis140(imei: string): Promise<Device | undefined>;
  record(deviceId: string, device: Device, positions: Position[]): Promise<{ accepted: number; duplicates: number }>;
  // Optional, so a minimal store (tests, a position-only adapter) still works.
  recordEvent?(deviceId: string, device: Device, event: DeviceEvent): Promise<boolean>;
  touch?(deviceId: string): Promise<void>;
  capture?(entry: Capture): Promise<void>;
};
export type GatewayEvent =
  | { msg: 'unknown device'; imei: string; remote: string }
  | { msg: 'device switched imei'; from: string; to: string }
  | { msg: 'device revoked'; imei: string }
  // Raised the moment a live panic packet is parsed, before any database work; the attributed
  // 'emergency' event follows once the unit is identified.
  | { msg: 'emergency received'; imei: string; remote: string }
  | { msg: 'emergency'; imei: string; schoolId: string; vehicleId: string; capturedAt: number | null }
  | { msg: 'recheck failed'; imei: string; error: string }
  | { msg: 'event store failed'; imei: string; kind: string; error: string }
  | { msg: 'capture stopped'; captured: number; reason: string }
  | { msg: 'store failed'; imei: string; error: string }
  | { msg: 'lookup failed'; error: string }
  | { msg: 'rejected address'; remote: string }
  | { msg: 'too many connections'; remote: string }
  | { msg: 'connection closed'; imei: string | null; remote: string; stored: number; dropped: Record<string, number> };
export type GatewayOptions = {
  profile?: Ais140Profile;
  maxConnections?: number;
  maxPerAddress?: number;     // one depot NAT may carry many units, but not thousands
  bindTimeoutMs?: number;     // a connection must identify itself quickly
  idleMs?: number;
  maxLifetimeMs?: number;     // units reconnect; bounds slow-trickle and revocation lag
  recheckMs?: number;         // re-validate the device (revocation) on a long-lived connection
  maxPositionsPerMinute?: number;
  maxHistoryPerMinute?: number; // buffered (H) packets after an outage get a larger budget
  maxQueuedPackets?: number;  // backpressure: pause reading above this
  flushMs?: number;
  unknownCacheMs?: number;    // negative cache, so unknown IMEIs cannot hammer the database
  allowAddresses?: Set<string>;
  captureUntil?: number;      // record raw packets until this time (ms); off when unset
  maxCaptures?: number;       // per process, so a forgotten switch cannot fill the database
  maxHealthPerMinute?: number;
  maxBufferedPanicsPerMinute?: number; // stored buffered (not live) panics per connection; live panics are never limited
  // Live positions per unit across all its connections to this process (#98): a burst, then a
  // steady rate. Buffered history keeps its own per-connection budget. Panics are never limited.
  positionBurst?: number;
  positionsPerSecond?: number;
  now?: () => number;
  onEvent?: (event: GatewayEvent) => void;
};

export function createGateway(store: GatewayStore, options: GatewayOptions = {}): Server {
  const { profile = DEFAULT_PROFILE, maxConnections = 5000, maxPerAddress = 50, bindTimeoutMs = 60_000,
    idleMs = 5 * 60_000, maxLifetimeMs = 6 * 60 * 60_000, recheckMs = 5 * 60_000, maxPositionsPerMinute = 120, maxHistoryPerMinute = 3000,
    maxQueuedPackets = 500, flushMs = 1000, unknownCacheMs = 60_000, allowAddresses, now = Date.now,
    captureUntil, maxCaptures = 20_000, maxHealthPerMinute = 30, maxBufferedPanicsPerMinute = 60, positionBurst = 30, positionsPerSecond = 1, onEvent = () => {} } = options;
  let captured = 0;
  let captureQueue = 0;
  let captureChain: Promise<void> = Promise.resolve();
  let captureOn = captureUntil !== undefined && store.capture !== undefined;
  // Capture never blocks or breaks ingest: failures and the cap just switch it off.
  const capture = (entry: Capture) => {
    if (!captureOn) return;
    if (now() > (captureUntil ?? 0) || captured >= maxCaptures) {
      captureOn = false;
      onEvent({ msg: 'capture stopped', captured, reason: captured >= maxCaptures ? 'limit' : 'expired' });
      return;
    }
    // One insert at a time (at most one pool connection), in arrival order. Only a backlog
    // over 1000 packets is shed, so a capture session keeps every packet at normal rates.
    if (captureQueue >= 1000) return;
    captured++;
    captureQueue++;
    captureChain = captureChain.then(() => (captureOn ? store.capture!(entry) : undefined)).then(
      () => { captureQueue--; },
      error => {
        captureQueue--;
        if (captureOn) { captureOn = false; onEvent({ msg: 'capture stopped', captured, reason: String(error) }); }
      },
    );
  };
  const perAddress = new Map<string, number>();
  // GCRA per IMEI: the time (ms) the next live position is due. A reconnect does not reset it.
  const due = new Map<string, number>();
  const takeLive = (imei: string): boolean => {
    const step = 1000 / positionsPerSecond;
    const at = Math.max(due.get(imei) ?? 0, now());
    if (at - now() > (positionBurst - 1) * step) return false;
    if (due.size > 50_000) for (const [k, v] of due) if (v < now()) due.delete(k);
    due.set(imei, at + step);
    return true;
  };
  const unknown = new Map<string, number>(); // imei -> expiry
  const server = createServer(socket => handle(socket));
  server.maxConnections = maxConnections;

  async function lookup(imei: string): Promise<Device | undefined> {
    const until = unknown.get(imei);
    if (until !== undefined && until > now()) return undefined;
    const device = await store.findAis140(imei);
    if (!device) {
      if (unknown.size > 10_000) unknown.clear();
      unknown.set(imei, now() + unknownCacheMs);
    }
    return device;
  }

  function handle(socket: Socket) {
    const remote = (socket.remoteAddress ?? 'unknown').replace(/^::ffff:/, '');
    // Optional allowlist: AIS-140 has no device credential, so restricting source networks
    // (the SIM provider's APN range) is the strongest control available.
    if (allowAddresses && !allowAddresses.has(remote)) {
      onEvent({ msg: 'rejected address', remote });
      socket.destroy();
      return;
    }
    const open = (perAddress.get(remote) ?? 0) + 1;
    if (open > maxPerAddress) {
      onEvent({ msg: 'too many connections', remote });
      socket.destroy();
      return;
    }
    perAddress.set(remote, open);

    socket.setEncoding('latin1');
    socket.setKeepAlive(true, 60_000);
    socket.setTimeout(idleMs, () => socket.destroy());
    const bindDeadline = setTimeout(() => { if (!bound) socket.destroy(); }, bindTimeoutMs);
    // end() only half-closes; destroy after a grace period so a trickling peer cannot hold the slot.
    const lifetime = setTimeout(() => { socket.end(); setTimeout(() => socket.destroy(), 5000).unref(); }, maxLifetimeMs);
    const framer = new PacketFramer();
    const dropped: Record<string, number> = {};
    const drop = (reason: string) => { dropped[reason] = (dropped[reason] ?? 0) + 1; };
    let bound: { imei: string; device: Device; checkedAt: number } | null = null;
    let pending: Position[] = [];
    let stored = 0;
    let queued = 0;
    let paused = false;
    let window = { start: now(), live: 0, history: 0, health: 0, panic: 0 };
    let lastTouch = 0;
    const seen = () => {
      if (!bound || !store.touch || now() - lastTouch < 30_000) return;
      lastTouch = now();
      store.touch(bound.imei).catch(() => {}); // best effort, never blocks or fails ingest
    };
    const ack = (kind: 'login' | 'health' | 'location' | 'emergency') => {
      const template = profile.ack?.[kind];
      // Skip rather than buffer when the peer is gone or not reading.
      if (template && bound && !closed && !socket.destroyed && socket.writableLength < 65_536) socket.write(template.split('{imei}').join(bound.imei));
    };
    // Returns whether the event is safely stored (inserted or already there). Emergencies retry,
    // because a unit that gets no ACK resends, but one that gets an ACK for a lost row does not.
    const saveEvent = async (event: DeviceEvent): Promise<boolean> => {
      if (!bound || !store.recordEvent) return false;
      const attempts = event.kind === 'emergency' ? 3 : 1;
      for (let i = 1; i <= attempts; i++) {
        try {
          await store.recordEvent(bound.imei, bound.device, event);
          return true;
        } catch (error) {
          if (i === attempts) { onEvent({ msg: 'event store failed', imei: bound.imei, kind: event.kind, error: String(error) }); return false; }
          await new Promise(r => setTimeout(r, 200 * i));
        }
      }
      return false;
    };
    let work: Promise<void> = Promise.resolve();
    let timer: ReturnType<typeof setTimeout> | null = null;
    let closed = false;   // the socket is gone (timers stop)
    let rejected = false; // we refused this unit: process nothing further

    const close = () => { rejected = true; closed = true; socket.destroy(); };
    const flush = async () => {
      if (timer) { clearTimeout(timer); timer = null; }
      while (bound && pending.length) {
        const batch = pending.splice(0, MAX_BATCH);
        try {
          stored += (await store.record(bound.imei, bound.device, batch)).accepted;
        } catch (error) {
          // This batch is lost; units resend buffered history (H) packets after reconnecting.
          onEvent({ msg: 'store failed', imei: bound.imei, error: String(error) });
          drop('store failed');
        }
      }
    };
    // Every job is caught here, so a database outage can never become an unhandled rejection.
    const enqueue = (job: () => Promise<void>) => {
      work = work.then(job).catch(error => { onEvent({ msg: 'lookup failed', error: String(error) }); close(); });
    };

    const processPackets = async (packets: string[]) => {
      for (const packet of packets) {
        queued--;
        if (rejected) continue;
        const parsed = parsePacket(packet, profile);
        capture({ remote, imei: parsed.kind === 'ignored' ? bound?.imei ?? null : parsed.imei ?? bound?.imei ?? null, packet,
          outcome: parsed.kind === 'ignored' ? `ignored: ${parsed.reason}` : parsed.kind });
        if (parsed.kind === 'ignored') { drop(parsed.reason); continue; }
        const panic = parsed.kind === 'emergency' || (parsed.kind === 'location' && parsed.emergency);
        if (panic && parsed.live) onEvent({ msg: 'emergency received', imei: parsed.imei, remote });
        // A unit without a GPS fix still logs in and sends health packets: bind on those too,
        // so it is not disconnected in a loop while it waits for satellites.
        if (parsed.kind === 'login' || parsed.kind === 'health') {
          if (!bound && parsed.imei) {
            const device = await lookup(parsed.imei);
            if (!device) { onEvent({ msg: 'unknown device', imei: parsed.imei, remote }); close(); continue; }
            bound = { imei: parsed.imei, device, checkedAt: now() };
          }
          if (!bound || (parsed.imei && parsed.imei !== bound.imei)) continue;
          seen();
          ack(parsed.kind);
          if (parsed.kind === 'health') {
            if (now() - window.start > 60_000) window = { start: now(), live: 0, history: 0, health: 0, panic: 0 };
            if (++window.health > maxHealthPerMinute) { drop('rate limit'); continue; }
            await saveEvent({ kind: 'health', capturedAt: null, live: true, latitude: null, longitude: null, fields: parsed.fields });
          }
          continue;
        }
        if (parsed.kind !== 'location' && parsed.kind !== 'emergency') continue;
        if (!bound) {
          const device = await lookup(parsed.imei);
          if (!device) {
            onEvent({ msg: 'unknown device', imei: parsed.imei, remote });
            close(); // fail closed: do not keep talking to unregistered units
            continue;
          }
          bound = { imei: parsed.imei, device, checkedAt: now() };
        } else if (parsed.imei !== bound.imei) {
          // One connection is one unit; a different IMEI mid-stream is ignored, never trusted.
          onEvent({ msg: 'device switched imei', from: bound.imei, to: parsed.imei });
          drop('imei switch');
          continue;
        } else if (now() - bound.checkedAt > recheckMs) {
          // A database blip during the revocation re-check must not drop this unit (or its
          // panic): keep the known binding and try again in 30 s.
          let device: Device | undefined | null = null;
          try { device = await store.findAis140(bound.imei); } catch (error) {
            onEvent({ msg: 'recheck failed', imei: bound.imei, error: String(error) });
            bound = { ...bound, checkedAt: now() - recheckMs + 30_000 };
          }
          if (device === undefined) { onEvent({ msg: 'device revoked', imei: bound.imei }); await flush(); close(); continue; }
          if (device) bound = { imei: bound.imei, device, checkedAt: now() };
        }
        seen();
        // Panics come before position checks and rate limits: a panic without a fix, or during a
        // flood, is still an alarm and still recorded. Every panic is recorded (a buffered one is
        // evidence); only a live one is an alarm, raised before the database write.
        // A replayed (buffered) panic is evidence, not an alarm: cap how many a connection may store
        // per minute so a spoofed IMEI cannot fill the undeletable emergency log. Live panics always pass.
        let storePanic = panic;
        if (panic && !parsed.live) {
          if (now() - window.start > 60_000) window = { start: now(), live: 0, history: 0, health: 0, panic: 0 };
          if (++window.panic > maxBufferedPanicsPerMinute) { drop('panic rate limit'); storePanic = false; }
        }
        if (storePanic) {
          if (parsed.live) onEvent({ msg: 'emergency', imei: bound.imei, ...bound.device, capturedAt: parsed.capturedAt });
          const savedPanic = await saveEvent({ kind: 'emergency', capturedAt: parsed.capturedAt, live: parsed.live,
            latitude: parsed.kind === 'location' ? parsed.latitude : null, longitude: parsed.kind === 'location' ? parsed.longitude : null,
            fields: parsed.fields });
          // No ACK unless stored, so the unit keeps resending it.
          if (savedPanic) ack('emergency');
          if (parsed.kind === 'emergency') continue;
        }
        // A bare emergency packet carries no position; whether stored or capped it ends here.
        if (parsed.kind === 'emergency') continue;
        const position = { capturedAt: parsed.capturedAt, latitude: parsed.latitude, longitude: parsed.longitude };
        if (!isValidPosition(position, now())) { drop('invalid position'); continue; }
        if (now() - window.start > 60_000) window = { start: now(), live: 0, history: 0, health: 0, panic: 0 };
        if (parsed.live ? ++window.live > maxPositionsPerMinute || !takeLive(bound.imei) : ++window.history > maxHistoryPerMinute) { drop('rate limit'); continue; }
        if (!panic) ack('location');
        pending.push({ ...position, speedKmh: parsed.speedKmh, live: parsed.live });
        if (pending.length >= MAX_BATCH) await flush();
      }
      if (paused && queued < maxQueuedPackets / 2 && !closed) { paused = false; socket.resume(); }
      if (pending.length && !timer && !closed) timer = setTimeout(() => enqueue(flush), flushMs);
    };

    socket.on('data', (chunk: string) => {
      const packets = framer.push(chunk);
      if (!packets.length) return;
      queued += packets.length;
      // Backpressure: stop reading while the database catches up.
      if (queued > maxQueuedPackets && !paused) { paused = true; socket.pause(); }
      enqueue(() => processPackets(packets));
    });
    socket.on('error', () => {});
    socket.on('close', () => {
      closed = true;
      clearTimeout(bindDeadline);
      clearTimeout(lifetime);
      if (timer) clearTimeout(timer);
      const left = (perAddress.get(remote) ?? 1) - 1;
      if (left > 0) perAddress.set(remote, left); else perAddress.delete(remote);
      if (framer.dropped) dropped.framing = framer.dropped;
      // Keep whatever arrived before the unit hung up, then report what happened.
      enqueue(async () => {
        await flush();
        onEvent({ msg: 'connection closed', imei: bound?.imei ?? null, remote, stored, dropped });
      });
    });
  }

  return server;
}
