// AIS-140 TCP gateway process. Runs separately from the HTTP API so a flood of device
// connections cannot starve parent and crew requests. Point the unit's second server
// (IP:port) here; the state backend stays the first server.
import pg from 'pg';
import { deviceStore } from '../devices/ingest.ts';
import { createGateway } from './server.ts';

const log = (level: string, entry: Record<string, unknown>) => console.log(JSON.stringify({ level, time: new Date().toISOString(), ...entry }));
const url = process.env.DATABASE_URL;
if (!url) throw new Error('Set DATABASE_URL');
const port = Number(process.env.GATEWAY_PORT ?? 5023);
const allow = process.env.GATEWAY_ALLOW_ADDRESSES?.split(',').map(s => s.trim()).filter(Boolean);
// Timeouts, so a hung query cannot stall a connection's packets (and a panic behind them).
const pool = new pg.Pool({ connectionString: url, max: Number(process.env.PG_POOL_MAX ?? 5), statement_timeout: 5000, query_timeout: 6000 });
// An idle client error must not crash the process; queries report their own failures.
pool.on('error', error => log('error', { msg: 'pool error', error: String(error) }));
const store = deviceStore(pool);
// Raw packet capture for a new vendor: set GATEWAY_CAPTURE_UNTIL to an ISO time a few hours ahead.
const captureUntil = process.env.GATEWAY_CAPTURE_UNTIL ? Date.parse(process.env.GATEWAY_CAPTURE_UNTIL) : undefined;
if (captureUntil !== undefined && Number.isNaN(captureUntil)) throw new Error('GATEWAY_CAPTURE_UNTIL must be an ISO time');
if (captureUntil) log('warn', { msg: 'packet capture on', until: new Date(captureUntil).toISOString() });
// Captures hold positions: keep them 7 days only.
const purge = () => Promise.all([store.purgeCaptures(), store.purgeHealth()]).then(
  ([captures, health]) => { if (captures || health) log('info', { msg: 'purged', captures, health }); },
  error => log('error', { msg: 'purge failed', error: String(error) }));
void purge();
setInterval(purge, 6 * 60 * 60_000).unref();
const server = createGateway(store, {
  captureUntil,
  allowAddresses: allow?.length ? new Set(allow) : undefined,
  onEvent: event => log(event.msg === 'emergency' ? 'warn' : 'info', event),
});
// Track sockets so shutdown does not wait hours for long-lived unit connections.
const sockets = new Set<import('node:net').Socket>();
server.on('connection', socket => { sockets.add(socket); socket.on('close', () => sockets.delete(socket)); });
server.listen(port, () => log('info', { msg: 'gateway listening', port }));
const stop = () => {
  server.close(() => void pool.end().then(() => process.exit(0)));
  // Units reconnect within seconds; buffered positions arrive again as history packets.
  setTimeout(() => { for (const socket of sockets) socket.destroy(); }, 2000).unref();
};
process.on('SIGTERM', stop);
process.on('SIGINT', stop);
