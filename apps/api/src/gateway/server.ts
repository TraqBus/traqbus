import { createServer, type Server, type Socket } from 'node:net';
import { isValidPosition, MAX_BATCH, type Device, type Position } from '../devices/ingest.ts';
import { DEFAULT_PROFILE, parsePacket, type Ais140Profile } from './ais140.ts';
import { PacketFramer } from './framing.ts';

// The gateway writes through the same store as HTTPS device ingest, so every source lands in
// vehicle_positions and the rest of the system does not care how a position arrived.
export type GatewayStore = {
  findAis140(imei: string): Promise<Device | undefined>;
  record(deviceId: string, device: Device, positions: Position[]): Promise<{ accepted: number; duplicates: number }>;
};
export type GatewayEvent =
  | { msg: 'unknown device'; imei: string; remote: string }
  | { msg: 'device switched imei'; from: string; to: string }
  | { msg: 'device revoked'; imei: string }
  | { msg: 'emergency'; imei: string; schoolId: string; vehicleId: string; capturedAt: number }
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
  now?: () => number;
  onEvent?: (event: GatewayEvent) => void;
};

export function createGateway(store: GatewayStore, options: GatewayOptions = {}): Server {
  const { profile = DEFAULT_PROFILE, maxConnections = 5000, maxPerAddress = 50, bindTimeoutMs = 60_000,
    idleMs = 5 * 60_000, maxLifetimeMs = 6 * 60 * 60_000, recheckMs = 5 * 60_000, maxPositionsPerMinute = 120, maxHistoryPerMinute = 3000,
    maxQueuedPackets = 500, flushMs = 1000, unknownCacheMs = 60_000, allowAddresses, now = Date.now,
    onEvent = () => {} } = options;
  const perAddress = new Map<string, number>();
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
    let window = { start: now(), live: 0, history: 0 };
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
        if (parsed.kind === 'ignored') { drop(parsed.reason); continue; }
        // A unit without a GPS fix still logs in and sends health packets: bind on those too,
        // so it is not disconnected in a loop while it waits for satellites.
        if (parsed.kind !== 'location') {
          if (!bound && parsed.imei) {
            const device = await lookup(parsed.imei);
            if (!device) { onEvent({ msg: 'unknown device', imei: parsed.imei, remote }); close(); continue; }
            bound = { imei: parsed.imei, device, checkedAt: now() };
          }
          continue;
        }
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
          const device = await store.findAis140(bound.imei);
          if (!device) { onEvent({ msg: 'device revoked', imei: bound.imei }); await flush(); close(); continue; }
          bound = { imei: bound.imei, device, checkedAt: now() };
        }
        const position = { capturedAt: parsed.capturedAt, latitude: parsed.latitude, longitude: parsed.longitude };
        if (!isValidPosition(position, now())) { drop('invalid position'); continue; }
        if (now() - window.start > 60_000) window = { start: now(), live: 0, history: 0 };
        if (parsed.live ? ++window.live > maxPositionsPerMinute : ++window.history > maxHistoryPerMinute) { drop('rate limit'); continue; }
        // Only a live panic is an alarm; a buffered (history) one is a record of the past.
        if (parsed.emergency && parsed.live) onEvent({ msg: 'emergency', imei: bound.imei, ...bound.device, capturedAt: parsed.capturedAt });
        pending.push(position);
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
