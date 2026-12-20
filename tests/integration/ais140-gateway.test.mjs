import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { once } from 'node:events';
import { connect } from 'node:net';
import { test } from 'node:test';
import pg from 'pg';
import { deviceStore } from '../../apps/api/src/devices/ingest.ts';
import { createGateway } from '../../apps/api/src/gateway/server.ts';
import { DEFAULT_PROFILE } from '../../apps/api/src/gateway/ais140.ts';
import { buildEpb, buildPacket } from '../../scripts/ais140-sim.mjs';
import { setupSchema, schemaUrl } from '../helpers/db.mjs';

const IMEI = '861234567890123';
const OTHER = '861234567890999';
const hash = value => createHash('sha256').update(value).digest('hex');
const until = async done => { for (let i = 0; i < 200 && !await done(); i++) await wait(25); };
const wait = ms => new Promise(r => setTimeout(r, ms));

test('AIS-140 gateway: registered units stream positions into the shared store', async t => {
  const connectionString = process.env.TRAQBUS_TEST_DATABASE_URL;
  assert(connectionString, 'Set TRAQBUS_TEST_DATABASE_URL');
  const { setup, schema, cleanup } = await setupSchema(connectionString);
  t.after(cleanup);
  await setup.query(`
    INSERT INTO schools VALUES ('s1');
    INSERT INTO vehicles (school_id, id, registration) VALUES ('s1','v1','RJ14-PB-0001');
    INSERT INTO tracking_devices (id, school_id, vehicle_id, kind, secret_sha256, revoked_at) VALUES
      ('${IMEI}','s1','v1','ais140','${hash('unused')}', NULL),
      ('${OTHER}','s1','v1','ais140','${hash('unused2')}', now()),
      ('vendor1','s1','v1','vendor_feed','${hash('v')}', NULL);
    UPDATE tracking_devices SET activated_at = now();
    INSERT INTO tracking_devices (id, school_id, vehicle_id, kind, secret_sha256) VALUES ('861234567890777','s1','v1','ais140','${hash('p')}');
  `);
  const pool = new pg.Pool({ connectionString: schemaUrl(connectionString, schema) });
  t.after(() => pool.end());
  const events = [];
  const gateway = createGateway(deviceStore(pool), { flushMs: 50, onEvent: e => events.push(e) });
  gateway.listen(0, '127.0.0.1');
  await once(gateway, 'listening');
  const sockets = [];
  t.after(() => new Promise(resolve => { for (const s of sockets) s.destroy(); gateway.close(resolve); }));
  const port = gateway.address().port;
  const positions = async () => (await setup.query(`SELECT captured_at::bigint AS at, latitude FROM "${schema}".vehicle_positions ORDER BY captured_at`)).rows.map(r => [Number(r.at), r.latitude]);
  async function open() {
    const socket = connect(port, '127.0.0.1');
    sockets.push(socket);
    await once(socket, 'connect');
    return socket;
  }

  await t.test('a registered unit streams live and buffered packets, split across writes', async () => {
    const now = Math.floor(Date.now() / 1000) * 1000 - 10_000; // AIS-140 time has 1 s resolution
    const socket = await open();
    const stream = '$LGN,TRQ,' + IMEI + ',1.0*\r\n'
      + buildPacket({ imei: IMEI, at: now, lat: 26.9, lon: 75.8 }) + '\r\n'
      + buildPacket({ imei: IMEI, at: now - 60_000, lat: 26.8, lon: 75.8, status: 'H' }) + '\r\n'
      + buildPacket({ imei: IMEI, at: now, lat: 26.9, lon: 75.8 }) + '\r\n'; // duplicate
    for (let i = 0; i < stream.length; i += 50) { socket.write(stream.slice(i, i + 50)); await wait(1); }
    await until(async () => (await positions()).length === 2);
    assert.deepEqual(await positions(), [[now - 60_000, 26.8], [now, 26.9]]);
    socket.end();
    await once(socket, 'close');
  });

  await t.test('unknown, revoked, pending and non-AIS-140 ids are disconnected and store nothing', async () => {
    const before = (await positions()).length;
    for (const imei of [OTHER, '869999999999999', '861234567890777']) {
      const socket = await open();
      socket.write(buildPacket({ imei, at: Date.now(), lat: 10, lon: 10 }) + '\r\n');
      await once(socket, 'close');
    }
    assert.equal((await positions()).length, before);
    assert.deepEqual(events.filter(e => e.msg === 'unknown device').map(e => e.imei), [OTHER, '869999999999999', '861234567890777'], 'a pending (not yet activated) unit is refused');
  });

  await t.test('a connection cannot switch to another IMEI; future and no-fix packets are dropped', async () => {
    const before = (await positions()).length;
    const socket = await open();
    socket.write(buildPacket({ imei: IMEI, at: Date.now() - 2000, lat: 26.95, lon: 75.8 }) + '\r\n');
    socket.write(buildPacket({ imei: '861234567890124', at: Date.now() - 1000, lat: 1, lon: 1 }) + '\r\n');
    socket.write(buildPacket({ imei: IMEI, at: Date.now() + 10 * 60_000, lat: 2, lon: 2 }) + '\r\n');
    socket.write(buildPacket({ imei: IMEI, at: Date.now() - 500, lat: 3, lon: 3, fix: 0 }) + '\r\n');
    socket.end(); // everything sent is handled and stored before the close is reported
    await until(() => events.some(e => e.msg === 'connection closed' && e.dropped['imei switch']));
    assert.equal((await positions()).length, before + 1);
    assert(events.some(e => e.msg === 'device switched imei'));
  });

  await t.test('panic packets raise an emergency event and are still stored', async () => {
    const socket = await open();
    socket.write(buildPacket({ imei: IMEI, at: Date.now() - 3000, lat: 26.96, lon: 75.8, status: 'H', emergency: 1 }) + '\r\n'); // old panic: record only
    socket.write(buildEpb({ imei: IMEI, at: Date.now() - 100, lat: 26.97, lon: 75.8 }) + '\r\n');
    socket.end(); // positions still flush when the unit hangs up
    await once(socket, 'close');
    // The alarm fires before storage; wait for the stored position too.
    for (let i = 0; i < 80 && !(events.some(e => e.msg === 'emergency') && (await positions()).some(([, lat]) => lat === 26.97)); i++) await wait(25);
    assert.deepEqual(events.filter(e => e.msg === 'emergency').map(e => [e.imei, e.schoolId, e.vehicleId]), [[IMEI, 's1', 'v1']]);
    assert((await positions()).some(([, lat]) => lat === 26.97));
  });

  await t.test('a database failure closes the connection without crashing the gateway', async () => {
    const broken = { findAis140: async () => { throw new Error('db down'); }, record: async () => { throw new Error('db down'); } };
    const g = createGateway(broken, { onEvent: e => events.push(e) });
    g.listen(0, '127.0.0.1');
    await once(g, 'listening');
    const socket = connect(g.address().port, '127.0.0.1');
    sockets.push(socket);
    await once(socket, 'connect');
    socket.write(buildPacket({ imei: IMEI, at: Date.now() - 1000, lat: 1, lon: 1 }) + '\r\n');
    await once(socket, 'close');
    assert(events.some(e => e.msg === 'lookup failed'));
    await new Promise(resolve => g.close(resolve));
  });

  await t.test('silent connections are dropped at the bind deadline; per-address cap applies', async () => {
    const g = createGateway(deviceStore(pool), { bindTimeoutMs: 100, maxPerAddress: 2, onEvent: e => events.push(e) });
    g.listen(0, '127.0.0.1');
    await once(g, 'listening');
    const open = () => { const s = connect(g.address().port, '127.0.0.1'); sockets.push(s); return s; };
    const a = open();
    const b = open();
    await Promise.all([once(a, 'connect'), once(b, 'connect')]);
    const c = open();
    await once(c, 'close'); // third from the same address is refused
    assert(events.some(e => e.msg === 'too many connections'));
    a.write('$NRM,'); // a trickle that never identifies a unit
    await Promise.all([once(a, 'close'), once(b, 'close')]);
    await new Promise(resolve => g.close(resolve));
  });

  await t.test('source allowlist rejects other addresses', async () => {
    const locked = createGateway(deviceStore(pool), { allowAddresses: new Set(['10.0.0.1']), onEvent: e => events.push(e) });
    locked.listen(0, '127.0.0.1');
    await once(locked, 'listening');
    const socket = connect(locked.address().port, '127.0.0.1');
    await once(socket, 'close');
    await new Promise(resolve => locked.close(resolve));
    assert(events.some(e => e.msg === 'rejected address'));
  });

  await t.test('telemetry: speed and live flag, panic stored once, health kept raw, last seen, acks, capture', async st => {
    const g = createGateway(deviceStore(pool), {
      flushMs: 20, captureUntil: Date.now() + 60_000, onEvent: e => events.push(e),
      profile: { ...DEFAULT_PROFILE, ack: { login: '$LGN,OK,{imei}*\r\n', emergency: '$EPB,ACK,{imei}*\r\n' } },
    });
    st.after(() => new Promise(resolve => { socket?.destroy(); g.close(resolve); }));
    let socket;
    g.listen(0, '127.0.0.1');
    await once(g, 'listening');
    const at = Math.floor(Date.now() / 1000) * 1000 - 5_000;
    socket = connect(g.address().port, '127.0.0.1');
    sockets.push(socket);
    await once(socket, 'connect');
    const replies = [];
    socket.setEncoding('latin1');
    socket.on('data', d => replies.push(d));
    socket.write('$LGN,TRQ,' + IMEI + ',1.0*\r\n'
      + '$HLM,TRQ,1.0,' + IMEI + ',87,20,0.1,60,10,0000,00,1.2,3.4*\r\n'
      + buildPacket({ imei: IMEI, at: at - 400_000, lat: 26.71, lon: 75.8, speed: 41.5 }) + '\r\n'
      + buildEpb({ imei: IMEI, at: at - 300_000, lat: 26.72, lon: 75.8 }) + '\r\n'
      + buildEpb({ imei: IMEI, at: at - 300_000, lat: 26.72, lon: 75.8 }) + '\r\n' // replayed: stored once
      + '$XYZ,junk*\r\n');
    await until(async () => (await positions()).some(([, lat]) => lat === 26.71));
    await wait(100); // the capture log is written behind it
    const q = async sql => (await setup.query(sql.replaceAll('S.', `"${schema}".`))).rows;
    const [pos] = await q(`SELECT speed_kmh, live FROM S.vehicle_positions WHERE latitude = 26.71`);
    assert.deepEqual(pos, { speed_kmh: 41.5, live: true });
    const ev = await q(`SELECT kind, live, captured_at::bigint AS at, fields[1] AS head FROM S.device_events WHERE kind = 'health' OR captured_at = ${at - 300_000} ORDER BY id`);
    assert.deepEqual(ev.map(e => [e.kind, e.head]), [['health', 'HLM'], ['emergency', 'EPB']], 'health kept raw; replayed panic stored once');
    assert.equal(Number(ev[1].at), at - 300_000);
    const [dev] = await q(`SELECT last_seen_at FROM S.tracking_devices WHERE id = '${IMEI}'`);
    assert(dev.last_seen_at, 'last seen recorded');
    assert.equal(replies.join(''), '$LGN,OK,' + IMEI + '*\r\n' + '$EPB,ACK,' + IMEI + '*\r\n$EPB,ACK,' + IMEI + '*\r\n', 'acks only where the profile defines them');
    const caps = await q(`SELECT imei, outcome FROM S.gateway_captures ORDER BY id`);
    assert.deepEqual(caps.map(c => c.outcome), ['login', 'health', 'location', 'location', 'location', 'ignored: header XYZ']);
    assert.equal(caps.at(-1).imei, IMEI, 'unparsed packets are tagged with the bound unit');
    await assert.rejects(setup.query(`DELETE FROM "${schema}".device_events WHERE kind = 'emergency'`), /emergency events are kept/);
    await setup.query(`DELETE FROM "${schema}".device_events WHERE kind = 'health'`); // health may be purged
    socket.end();
    await once(socket, 'close');
  });

  await t.test('capture also records packets from unknown units, and stops at its limit', async st => {
    const seen = [];
    const g = createGateway(deviceStore(pool), { captureUntil: Date.now() + 60_000, maxCaptures: 1, onEvent: e => seen.push(e) });
    st.after(() => new Promise(resolve => g.close(resolve)));
    g.listen(0, '127.0.0.1');
    await once(g, 'listening');
    const before = Number((await setup.query(`SELECT count(*) FROM "${schema}".gateway_captures`)).rows[0].count);
    const socket = connect(g.address().port, '127.0.0.1');
    sockets.push(socket);
    await once(socket, 'connect');
    socket.write(buildPacket({ imei: '869999999999999', at: Date.now() - 1000, lat: 1, lon: 1 }) + '\r\n');
    await once(socket, 'close');
    const g2 = connect(g.address().port, '127.0.0.1');
    sockets.push(g2);
    await once(g2, 'connect');
    g2.write(buildPacket({ imei: '869999999999998', at: Date.now() - 1000, lat: 1, lon: 1 }) + '\r\n');
    await once(g2, 'close');
    // The capture write is asynchronous: wait for it (a fixed 50 ms sleep was flaky under load), then
    // a little longer, so a wrongly captured second packet would also have landed.
    const captured = async () => (await setup.query(`SELECT imei, outcome FROM "${schema}".gateway_captures ORDER BY id OFFSET ${before}`)).rows;
    for (let i = 0; i < 60 && (await captured()).length === 0; i++) await wait(50);
    await wait(100);
    assert.deepEqual(await captured(), [{ imei: '869999999999999', outcome: 'location' }]);
    assert(seen.some(e => e.msg === 'capture stopped' && e.reason === 'limit'));
  });

  await t.test('panics survive what drops positions: no fix, a flood, and a failing database', async st => {
    const seen = [];
    const ackProfile = { ...DEFAULT_PROFILE, ack: { emergency: 'ACK\r\n' } };
    const startOn = async store => {
      const g = createGateway(store, { flushMs: 20, maxPositionsPerMinute: 1, profile: ackProfile, onEvent: e => seen.push(e) });
      st.after(() => new Promise(resolve => g.close(resolve)));
      g.listen(0, '127.0.0.1');
      await once(g, 'listening');
      const socket = connect(g.address().port, '127.0.0.1');
      sockets.push(socket);
      await once(socket, 'connect');
      const replies = [];
      socket.setEncoding('latin1');
      socket.on('data', d => replies.push(d));
      return { socket, replies };
    };
    const at = Math.floor(Date.now() / 1000) * 1000 - 2_000;
    const noFix = buildPacket({ imei: IMEI, at: at - 700_000, lat: 26.5, lon: 75.8, fix: 0, emergency: 1 });

    // Real store: the rate limit (1/min) is spent by the first position; a panic without a fix
    // and a flagged panic after it are both raised, stored and acknowledged.
    const real = await startOn(deviceStore(pool));
    real.socket.write(buildPacket({ imei: IMEI, at: at - 800_000, lat: 26.4, lon: 75.8 }) + '\r\n' + noFix + '\r\n'
      + buildPacket({ imei: IMEI, at: at - 600_000, lat: 26.6, lon: 75.8, emergency: 1 }) + '\r\n');
    for (let i = 0; i < 40 && real.replies.join('').split('ACK').length < 3; i++) await wait(25);
    assert.equal(seen.filter(e => e.msg === 'emergency received').length, 2, 'raised before any database work');
    assert.deepEqual(seen.filter(e => e.msg === 'emergency').map(e => e.capturedAt), [at - 700_000, at - 600_000]);
    assert.equal(real.replies.join(''), 'ACK\r\nACK\r\n');
    const rows = (await setup.query(`SELECT captured_at::bigint AS at, latitude FROM "${schema}".device_events WHERE kind = 'emergency' AND captured_at IN (${at - 700_000}, ${at - 600_000}) ORDER BY captured_at`)).rows;
    assert.deepEqual(rows.map(r => [Number(r.at), r.latitude]), [[at - 700_000, null], [at - 600_000, 26.6]], 'no-fix panic stored without a position');
    real.socket.destroy();

    // Event writes failing: the alarm still fires, and no ACK goes out, so the unit resends.
    seen.length = 0;
    const failing = { ...deviceStore(pool), recordEvent: async () => { throw new Error('db down'); } };
    const down = await startOn(failing);
    down.socket.write(noFix + '\r\n');
    for (let i = 0; i < 80 && !seen.some(e => e.msg === 'event store failed'); i++) await wait(25);
    assert(seen.some(e => e.msg === 'emergency'), 'alarm raised');
    assert(seen.some(e => e.msg === 'event store failed' && e.kind === 'emergency'), 'failure reported after retries');
    assert.equal(down.replies.join(''), '', 'no ACK for a panic that was not stored');
    down.socket.destroy();
  });

  await t.test('live positions are limited per unit across connections, panics never (#98)', async st => {
    const seen = [];
    const g = createGateway(deviceStore(pool), { flushMs: 20, positionBurst: 3, onEvent: e => seen.push(e) });
    st.after(() => new Promise(resolve => g.close(resolve)));
    g.listen(0, '127.0.0.1');
    await once(g, 'listening');
    const base = Math.floor(Date.now() / 1000) * 1000 - 3_000_000;
    const count = async () => Number((await setup.query(`SELECT count(*) FROM "${schema}".vehicle_positions WHERE captured_at >= ${base} AND captured_at < ${base + 100_000}`)).rows[0].count);
    const flood = async (from, n, extra = '') => {
      const socket = connect(g.address().port, '127.0.0.1');
      sockets.push(socket);
      await once(socket, 'connect');
      let data = '';
      for (let i = 0; i < n; i++) data += buildPacket({ imei: IMEI, at: base + (from + i) * 1000, lat: 26.7, lon: 75.8 }) + '\r\n';
      socket.write(data + extra);
      socket.end();
      await once(socket, 'close');
    };
    // A reconnect does not refill the budget: 3 of 6 are stored, none of the next 4.
    await flood(0, 6);
    await flood(10, 4, buildPacket({ imei: IMEI, at: base + 50_000, lat: 26.71, lon: 75.8, emergency: 1 }) + '\r\n'
      + buildEpb({ imei: IMEI, at: base + 51_000, lat: 26.72, lon: 75.8 }) + '\r\n');
    for (let i = 0; i < 40 && seen.filter(e => e.msg === 'connection closed').length < 2; i++) await wait(25);
    await wait(100);
    assert.equal(await count(), 3);
    assert.ok(seen.some(e => e.msg === 'connection closed' && e.dropped['rate limit'] >= 4));
    const panics = (await setup.query(`SELECT captured_at::bigint AS at FROM "${schema}".device_events WHERE kind = 'emergency' AND captured_at >= ${base + 50_000} AND captured_at < ${base + 60_000} ORDER BY captured_at`)).rows;
    assert.deepEqual(panics.map(r => Number(r.at)), [base + 50_000, base + 51_000], 'panics are stored while positions are dropped');
  });

  await t.test('buffered panics are capped per connection, live panics are not', async st => {
    const g = createGateway(deviceStore(pool), { flushMs: 20, maxBufferedPanicsPerMinute: 2 });
    st.after(() => new Promise(resolve => g.close(resolve)));
    g.listen(0, '127.0.0.1');
    await once(g, 'listening');
    const base = Math.floor(Date.now() / 1000) * 1000 - 5_000_000;
    const socket = connect(g.address().port, '127.0.0.1');
    sockets.push(socket);
    await once(socket, 'connect');
    let data = '';
    for (let i = 0; i < 5; i++) data += buildPacket({ imei: IMEI, at: base + i * 1000, lat: 26.7, lon: 75.8, status: 'H', emergency: 1 }) + '\r\n';
    data += buildPacket({ imei: IMEI, at: Date.now() - 2000, lat: 26.7, lon: 75.8, status: 'L', emergency: 1 }) + '\r\n';
    socket.write(data);
    socket.end();
    await once(socket, 'close');
    await until(async () => (await setup.query(`SELECT 1 FROM "${schema}".device_events WHERE kind = 'emergency' AND live AND latitude = 26.7`)).rowCount > 0); // the live one is last
    const buffered = Number((await setup.query(`SELECT count(*) FROM "${schema}".device_events WHERE kind = 'emergency' AND captured_at >= ${base} AND captured_at < ${base + 10_000}`)).rows[0].count);
    assert.equal(buffered, 2, 'only the cap of replayed panics is stored');
    const live = Number((await setup.query(`SELECT count(*) FROM "${schema}".device_events WHERE kind = 'emergency' AND live AND captured_at > ${Date.now() - 60_000}`)).rows[0].count);
    assert.ok(live >= 1, 'the live panic is stored past the cap');
  });
});
