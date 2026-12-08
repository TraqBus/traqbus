// AIS-140 unit simulator. Builds packets in the default profile layout and streams them over TCP,
// the way a real VLTD reports to its second server. Also imported by tests as the packet builder.
//   node scripts/ais140-sim.mjs <host> <port> <imei> [seconds=60] [intervalMs=5000]
import { connect } from 'node:net';
import { pathToFileURL } from 'node:url';

const pad = (n, w = 2) => String(n).padStart(w, '0');
export function buildPacket({ header = 'NRM', imei, at, lat, lon, status = 'L', emergency = 0, speed = 32.5, fix = 1, checksum = true }) {
  const d = new Date(at);
  const date = `${pad(d.getUTCDate())}${pad(d.getUTCMonth() + 1)}${d.getUTCFullYear()}`;
  const time = `${pad(d.getUTCHours())}${pad(d.getUTCMinutes())}${pad(d.getUTCSeconds())}`;
  const fields = [header, 'TRQSIM', '1.0.0', 'NR', '01', status, imei, 'RJ14PB0001', fix, date, time,
    Math.abs(lat).toFixed(6), lat < 0 ? 'S' : 'N', Math.abs(lon).toFixed(6), lon < 0 ? 'W' : 'E', speed,
    '90.0', '12', '420.0', '1.2', '0.9', 'AIRTEL', '1', '1', '12.4', '4.1', emergency, 'C', '28', '404', '10', '1A2B', '3C4D', '000001'];
  const body = fields.join(',');
  if (!checksum) return '$' + body + '*';
  let x = 0;
  for (const ch of body) x ^= ch.charCodeAt(0);
  return '$' + body + '*' + x.toString(16).toUpperCase().padStart(2, '0');
}

// Emergency (panic) message in the AIS-140 EPB layout used by DEFAULT_PROFILE.byHeader.EPB.
export function buildEpb({ imei, at, lat, lon, speed = 20 }) {
  const d = new Date(at);
  const stamp = pad(d.getUTCDate()) + pad(d.getUTCMonth() + 1) + d.getUTCFullYear() + pad(d.getUTCHours()) + pad(d.getUTCMinutes()) + pad(d.getUTCSeconds());
  const body = ['EPB', 'EMR', imei, 'NM', stamp, 'A', Math.abs(lat).toFixed(6), lat < 0 ? 'S' : 'N', Math.abs(lon).toFixed(6), lon < 0 ? 'W' : 'E', '420.0', speed, '0.0', 'G', 'RJ14PB0001', '112'].join(',');
  return '$' + body + '*';
}

async function main() {
  const [host, port, imei, seconds = '60', intervalMs = '5000'] = process.argv.slice(2);
  if (!host || !port || !/^\d{15}$/.test(imei ?? '')) throw new Error('Usage: ais140-sim.mjs <host> <port> <15-digit imei> [seconds] [intervalMs]');
  const socket = connect(Number(port), host);
  await new Promise((resolve, reject) => { socket.once('connect', resolve); socket.once('error', reject); });
  socket.write('$LGN,TRQSIM,' + imei + ',1.0.0*\r\n');
  // A loop around Jaipur at bus speed.
  const started = Date.now();
  for (let i = 0; Date.now() - started < Number(seconds) * 1000; i++) {
    const angle = i / 60;
    socket.write(buildPacket({ imei, at: Date.now(), lat: 26.9124 + 0.01 * Math.sin(angle), lon: 75.7873 + 0.01 * Math.cos(angle) }) + '\r\n');
    await new Promise(r => setTimeout(r, Number(intervalMs)));
  }
  socket.end();
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch(error => { console.error(String(error)); process.exit(1); });
}
