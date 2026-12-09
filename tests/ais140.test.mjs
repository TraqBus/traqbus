import assert from 'node:assert/strict';
import { test } from 'node:test';
import { checksumOk, parsePacket, parseTimestamp } from '../apps/api/src/gateway/ais140.ts';
import { MAX_PACKET, PacketFramer } from '../apps/api/src/gateway/framing.ts';
import { buildEpb, buildPacket } from '../scripts/ais140-sim.mjs';

const IMEI = '861234567890123';
const at = Date.UTC(2026, 11, 10, 7, 30, 15);

test('framer reassembles packets split and merged across TCP chunks and drops junk', () => {
  const a = buildPacket({ imei: IMEI, at, lat: 26.9, lon: 75.8 });
  const b = buildPacket({ imei: IMEI, at: at + 5000, lat: 26.91, lon: 75.81 });
  const f = new PacketFramer();
  const stream = 'garbage' + a + '\r\n' + b + '\r\n';
  const out = [];
  for (let i = 0; i < stream.length; i += 7) out.push(...f.push(stream.slice(i, i + 7)));
  assert.deepEqual(out, [a, b]);
  // Packets with no line break between them, and a '*' without checksum.
  assert.deepEqual(new PacketFramer().push('$LGN,1*$HLM,2*\n'), ['$LGN,1*', '$HLM,2*']);
});

test('framer bounds memory for a packet that never ends', () => {
  const f = new PacketFramer();
  assert.deepEqual(f.push('$' + 'x'.repeat(MAX_PACKET + 10)), []);
  assert(f.dropped >= 1);
  const good = buildPacket({ imei: IMEI, at, lat: 1, lon: 1 });
  assert.deepEqual(f.push(good + '\n'), [good], 'recovers on the next packet');
});

test('parses a live location packet in the default profile', () => {
  const parsed = parsePacket(buildPacket({ imei: IMEI, at, lat: 26.912345, lon: 75.787321 }));
  const { fields, ...rest } = parsed;
  assert.deepEqual(rest, { kind: 'location', imei: IMEI, capturedAt: at, latitude: 26.912345, longitude: 75.787321, speedKmh: 32.5, live: true, emergency: false });
  assert.equal(fields[0], 'NRM', 'raw fields kept for event records');
  assert.equal(parsePacket(buildPacket({ imei: IMEI, at, lat: 1, lon: 1, speed: 999 })).speedKmh, null, 'impossible speed dropped, position kept');
  assert.deepEqual(parsePacket('$HLM,TRQ,' + IMEI + ',87*').fields, ['HLM', 'TRQ', IMEI, '87']);
});

test('history, emergency, hemisphere and header kinds', () => {
  assert.equal(parsePacket(buildPacket({ imei: IMEI, at, lat: 1, lon: 1, status: 'H' })).live, false);
  assert.equal(parsePacket(buildPacket({ imei: IMEI, at, lat: 1, lon: 1, emergency: 1 })).emergency, true);
  const epb = parsePacket(buildEpb({ imei: IMEI, at, lat: 26.9, lon: 75.8 }));
  assert.deepEqual([epb.kind, epb.imei, epb.capturedAt, epb.latitude, epb.emergency, epb.live], ['location', IMEI, at, 26.9, true, true], 'EPB has its own layout');
  const sw = parsePacket(buildPacket({ imei: IMEI, at, lat: -33.9, lon: -70.6 }));
  assert.deepEqual([sw.latitude, sw.longitude], [-33.9, -70.6]);
  assert.equal(parsePacket('$LGN,TRQ,' + IMEI + ',1.0*').kind, 'login');
  assert.equal(parsePacket('$HLM,TRQ,' + IMEI + '*').kind, 'health');
  assert.equal(parsePacket('$XYZ,1,2*').kind, 'ignored');
});

test('rejects no-fix, bad imei, bad dates, null island and bad checksums', () => {
  assert.equal(parsePacket(buildPacket({ imei: IMEI, at, lat: 1, lon: 1, fix: 0 })).reason, 'no gps fix');
  const panic = parsePacket(buildPacket({ imei: IMEI, at, lat: 0, lon: 0, fix: 0, emergency: 1 }));
  assert.deepEqual([panic.kind, panic.imei, panic.capturedAt, panic.live], ['emergency', IMEI, at, true], 'a panic is never dropped for its position');
  assert.equal(parsePacket(buildPacket({ imei: '123', at, lat: 1, lon: 1 })).reason, 'imei');
  assert.equal(parsePacket(buildPacket({ imei: IMEI, at, lat: 0, lon: 0 })).reason, 'null island');
  assert.equal(parseTimestamp('31022026', '100000'), null, 'Feb 31');
  assert.equal(parseTimestamp('10122026', '250000'), null);
  const good = buildPacket({ imei: IMEI, at, lat: 1, lon: 1 });
  const tampered = good.replace('1.000000,N', '2.000000,N');
  assert.equal(checksumOk(good), true);
  assert.equal(parsePacket(tampered).reason, 'checksum');
  assert.equal(parsePacket(buildPacket({ imei: IMEI, at, lat: 1, lon: 1, checksum: false })).kind, 'location', 'no checksum is accepted');
});
