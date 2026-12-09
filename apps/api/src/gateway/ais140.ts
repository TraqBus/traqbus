// AIS-140 (ARAI) VLTD packet parsing. The standard fixes the fields, but vendors differ in
// header names and column order, so a profile maps field names to comma positions. DEFAULT
// follows the AIS-140 location packet table. Verify each vendor's protocol sheet and add a
// profile rather than editing the parser.
export type Ais140Profile = {
  name: string;
  locationHeaders: string[];   // packet headers that carry a position (e.g. NRM, EPB, $PVT)
  emergencyHeaders: string[];  // panic button packets
  loginHeaders: string[];
  healthHeaders: string[];
  field: FieldMap;
  // Packets with their own layout (the emergency message differs from the location packet).
  byHeader?: Record<string, Partial<FieldMap>>;
  // Replies some units expect before they keep sending (community reports, not the standard).
  // Templates with {imei}; sent only to registered units. Unset = send nothing. Set per vendor
  // from its protocol sheet or a packet capture, never guessed.
  ack?: Partial<Record<'login' | 'health' | 'location' | 'emergency', string>>;
};
export type FieldMap = { header: number; packetStatus?: number; imei: number; gpsFix: number; date: number; time: number;
  datetime?: number; lat: number; latDir: number; lon: number; lonDir: number; speed: number; emergency?: number };

export const DEFAULT_PROFILE: Ais140Profile = {
  name: 'ais140-default',
  locationHeaders: ['NRM', 'PVT', 'EPB', 'TA', 'ALT'],
  emergencyHeaders: ['EPB'],
  loginHeaders: ['LGN', 'LOGIN'],
  healthHeaders: ['HLM', 'HBT'],
  // $Header,Vendor,Firmware,PacketType,AlertId,PacketStatus,IMEI,RegNo,GpsFix,Date,Time,Lat,LatDir,Lon,LonDir,Speed,...,EmergencyStatus
  field: { header: 0, packetStatus: 5, imei: 6, gpsFix: 8, date: 9, time: 10, lat: 11, latDir: 12, lon: 13, lonDir: 14, speed: 15, emergency: 26 },
  // Emergency message: $EPB,EMR,IMEI,NM|SP,DDMMYYYYhhmmss,A|V,Lat,LatDir,Lon,LonDir,Alt,Speed,...
  // Taken from the AIS-140 emergency message format as we understand it. UNVERIFIED against real
  // units: confirm with a vendor packet capture before relying on panic alerts.
  byHeader: {
    EPB: { imei: 2, packetStatus: undefined, datetime: 4, gpsFix: 5, lat: 6, latDir: 7, lon: 8, lonDir: 9, speed: 11, emergency: undefined },
  },
};

export type Parsed =
  | { kind: 'location'; imei: string; capturedAt: number; latitude: number; longitude: number; speedKmh: number | null; live: boolean; emergency: boolean; fields: string[] }
  | { kind: 'login' | 'health'; imei: string | null; fields: string[] }
  // A panic whose position is unusable (no fix, bad coordinates): never dropped for that.
  | { kind: 'emergency'; imei: string; capturedAt: number | null; live: boolean; fields: string[] }
  | { kind: 'ignored'; reason: string };

const IMEI = /^\d{15}$/;

// DDMMYYYY + HHMMSS in UTC (AIS-140 mandates GPS/UTC time). Rejects impossible dates.
export function parseTimestamp(date: string, time: string): number | null {
  if (!/^\d{8}$/.test(date) || !/^\d{6}$/.test(time)) return null;
  const [d, m, y] = [+date.slice(0, 2), +date.slice(2, 4), +date.slice(4, 8)];
  const [hh, mm, ss] = [+time.slice(0, 2), +time.slice(2, 4), +time.slice(4, 6)];
  const ms = Date.UTC(y, m - 1, d, hh, mm, ss);
  const check = new Date(ms);
  if (check.getUTCDate() !== d || check.getUTCMonth() !== m - 1 || hh > 23 || mm > 59 || ss > 59) return null;
  return ms;
}

function coordinate(value: string, dir: string, max: number, negative: string): number | null {
  const n = Number(value);
  if (value === '' || !Number.isFinite(n) || Math.abs(n) > max) return null;
  return dir.toUpperCase() === negative ? -Math.abs(n) : n;
}

// Optional NMEA-style XOR checksum over the text between '$' and '*'. Only enforced when present.
export function checksumOk(packet: string): boolean {
  const star = packet.lastIndexOf('*');
  if (star < 0) return true;
  const given = packet.slice(star + 1).trim();
  if (!/^[0-9A-Fa-f]{2}$/.test(given)) return true; // vendors use other schemes; do not reject
  let x = 0;
  for (const ch of packet.slice(1, star)) x ^= ch.charCodeAt(0);
  return x === parseInt(given, 16);
}

export function parsePacket(packet: string, profile: Ais140Profile = DEFAULT_PROFILE): Parsed {
  if (!packet.startsWith('$')) return { kind: 'ignored', reason: 'no header' };
  if (!checksumOk(packet)) return { kind: 'ignored', reason: 'checksum' };
  const body = packet.slice(1, packet.includes('*') ? packet.lastIndexOf('*') : undefined);
  const f = body.split(',').map(s => s.trim());
  const header = (f[profile.field.header] ?? '').toUpperCase();
  const fields = f.slice(0, 64).map(v => v.slice(0, 64));
  const imeiAt = (i: number) => (IMEI.test(f[i] ?? '') ? f[i] : null);
  if (profile.loginHeaders.includes(header)) return { kind: 'login', imei: f.find(v => IMEI.test(v)) ?? null, fields };
  if (profile.healthHeaders.includes(header)) return { kind: 'health', imei: f.find(v => IMEI.test(v)) ?? null, fields };
  if (!profile.locationHeaders.includes(header)) return { kind: 'ignored', reason: `header ${header}` };
  const p: FieldMap = { ...profile.field, ...profile.byHeader?.[header] };
  const imei = imeiAt(p.imei);
  if (!imei) return { kind: 'ignored', reason: 'imei' };
  const live = p.packetStatus === undefined || (f[p.packetStatus] ?? 'L').toUpperCase() !== 'H'; // H = history (buffered) packet
  const emergency = profile.emergencyHeaders.includes(header) || (p.emergency !== undefined && f[p.emergency] === '1');
  const stamp = p.datetime !== undefined ? f[p.datetime] ?? '' : null;
  const capturedAt = stamp !== null ? parseTimestamp(stamp.slice(0, 8), stamp.slice(8, 14)) : parseTimestamp(f[p.date] ?? '', f[p.time] ?? '');
  const latitude = coordinate(f[p.lat] ?? '', f[p.latDir] ?? '', 90, 'S');
  const longitude = coordinate(f[p.lon] ?? '', f[p.lonDir] ?? '', 180, 'W');
  const fix = f[p.gpsFix] === '1' || f[p.gpsFix]?.toUpperCase() === 'A';
  const problem = !fix ? 'no gps fix' : capturedAt === null || latitude === null || longitude === null ? 'position'
    : latitude === 0 && longitude === 0 ? 'null island' : null;
  if (problem) return emergency ? { kind: 'emergency', imei, capturedAt, live, fields } : { kind: 'ignored', reason: problem };
  const speed = Number(f[p.speed]);
  const speedOk = Number.isFinite(speed) && f[p.speed] !== '' && speed >= 0 && speed <= 400;
  return {
    kind: 'location', imei, capturedAt: capturedAt!, latitude: latitude!, longitude: longitude!,
    speedKmh: speedOk ? speed : null, live, emergency, fields,
  };
}
