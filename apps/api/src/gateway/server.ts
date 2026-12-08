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
  | { msg: 'emergency'; imei: string; schoolId: string; vehicleId: string; capturedAt: number }
  | { msg: 'store failed'; imei: string; error: string }
  | { msg: 'rejected address'; remote: string };
export type GatewayOptions = {
  profile?: Ais140Profile;
  maxConnections?: number;
  idleMs?: number;
  flushMs?: number;
  allowAddresses?: Set<string>;
  now?: () => number;
  onEvent?: (event: GatewayEvent) => void;
};

export function createGateway(store: GatewayStore, options: GatewayOptions = {}): Server {
  const { profile = DEFAULT_PROFILE, maxConnections = 5000, idleMs = 5 * 60_000, flushMs = 1000,
    allowAddresses, now = Date.now, onEvent = () => {} } = options;
  const server = createServer(socket => handle(socket));
  server.maxConnections = maxConnections;

  function handle(socket: Socket) {
    const remote = socket.remoteAddress ?? 'unknown';
    // Optional allowlist: AIS-140 has no device credential, so restricting source networks
    // (the SIM provider's APN range) is the strongest control available.
    if (allowAddresses && !allowAddresses.has(remote.replace(/^::ffff:/, ''))) {
      onEvent({ msg: 'rejected address', remote });
      socket.destroy();
      return;
    }
    socket.setEncoding('latin1');
    socket.setKeepAlive(true, 60_000);
    socket.setTimeout(idleMs, () => socket.destroy());
    const framer = new PacketFramer();
    let bound: { imei: string; device: Device } | null = null;
    let pending: Position[] = [];
    let work: Promise<void> = Promise.resolve();
    let timer: ReturnType<typeof setTimeout> | null = null;
    let closed = false;

    const flush = async () => {
      if (timer) { clearTimeout(timer); timer = null; }
      if (!bound || pending.length === 0) return;
      const batch = pending.splice(0, MAX_BATCH);
      try {
        await store.record(bound.imei, bound.device, batch);
      } catch (error) {
        // Positions in this batch are lost; the unit will resend history (H) packets later.
        onEvent({ msg: 'store failed', imei: bound.imei, error: String(error) });
      }
      if (pending.length) await flush();
    };
    const enqueue = (job: () => Promise<void>) => { work = work.then(job, job); };

    const process = async (packets: string[]) => {
      for (const packet of packets) {
        const parsed = parsePacket(packet, profile);
        if (parsed.kind !== 'location') continue;
        if (!bound) {
          const device = await store.findAis140(parsed.imei);
          if (!device) {
            onEvent({ msg: 'unknown device', imei: parsed.imei, remote });
            closed = true;
            socket.destroy(); // fail closed: do not keep talking to unregistered units
            return;
          }
          bound = { imei: parsed.imei, device };
        } else if (parsed.imei !== bound.imei) {
          // One connection is one unit; a different IMEI mid-stream is ignored, never trusted.
          onEvent({ msg: 'device switched imei', from: bound.imei, to: parsed.imei });
          continue;
        }
        const position = { capturedAt: parsed.capturedAt, latitude: parsed.latitude, longitude: parsed.longitude };
        if (!isValidPosition(position, now())) continue;
        if (parsed.emergency) onEvent({ msg: 'emergency', imei: bound.imei, ...bound.device, capturedAt: parsed.capturedAt });
        pending.push(position);
        if (pending.length >= MAX_BATCH) await flush();
      }
      if (pending.length && !timer && !closed) timer = setTimeout(() => enqueue(flush), flushMs);
    };

    socket.on('data', (chunk: string) => {
      const packets = framer.push(chunk);
      if (packets.length) enqueue(() => process(packets));
    });
    socket.on('error', () => {});
    socket.on('close', () => {
      closed = true;
      if (timer) clearTimeout(timer);
      enqueue(flush); // keep whatever arrived before the unit hung up
    });
  }

  return server;
}
