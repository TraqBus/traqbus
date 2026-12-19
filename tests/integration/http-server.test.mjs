import assert from 'node:assert/strict';
import { once } from 'node:events';
import { request } from 'node:http';
import { test } from 'node:test';
import { createHttpServer } from '../../apps/api/src/http-server.ts';

const maxBodyBytes = 16 * 1024;

async function listen(t, handler) {
  const server = createHttpServer(handler);
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => new Promise((resolve, reject) => {
    server.close(error => error ? reject(error) : resolve());
  }));
  return server.address().port;
}

function exchange(port, { method = 'GET', path = '/', headers, chunks = [] } = {}) {
  return new Promise((resolve, reject) => {
    const outgoing = request({ host: '127.0.0.1', port, method, path, headers, agent: false }, response => {
      const body = [];
      response.on('data', chunk => body.push(chunk));
      response.once('error', reject);
      response.once('end', () => resolve({
        status: response.statusCode,
        headers: response.headers,
        body: Buffer.concat(body).toString('utf8'),
      }));
    });
    outgoing.once('error', reject);
    for (const chunk of chunks) outgoing.write(chunk);
    outgoing.end();
  });
}

test('the network bridge preserves the request contract and fetch response', async t => {
  const port = await listen(t, async incoming => Response.json({
    url: incoming.url,
    method: incoming.method,
    contentType: incoming.headers.get('content-type'),
    authorization: incoming.headers.get('authorization'),
    json: await incoming.json(),
  }, { status: 201, headers: { 'cache-control': 'no-store' } }));

  const result = await exchange(port, {
    method: 'POST',
    path: '/v1/trips?view=school%20a',
    headers: { host: 'external.example', 'content-type': 'application/json', authorization: 'Bearer fixture' },
    chunks: ['{"service', 'Date":"2026-11-28"}'],
  });

  assert.equal(result.status, 201);
  assert.match(result.headers['content-type'], /^application\/json/);
  assert.equal(result.headers['cache-control'], 'no-store');
  assert.deepEqual(JSON.parse(result.body), {
    url: 'http://traqbus.internal/v1/trips?view=school%20a',
    method: 'POST',
    contentType: 'application/json',
    authorization: 'Bearer fixture',
    json: { serviceDate: '2026-11-28' },
  });
});

test('the bridge permits an exact-limit body and rejects oversized bodies before invoking the handler', async t => {
  let calls = 0;
  const port = await listen(t, async incoming => {
    calls += 1;
    return Response.json({ bytes: (await incoming.arrayBuffer()).byteLength });
  });

  const limit = await exchange(port, { method: 'POST', chunks: [Buffer.alloc(maxBodyBytes)] });
  assert.equal(limit.status, 200);
  assert.deepEqual(JSON.parse(limit.body), { bytes: maxBodyBytes });

  const counted = await exchange(port, {
    method: 'POST',
    headers: { 'content-length': maxBodyBytes + 1 },
    chunks: [Buffer.alloc(maxBodyBytes + 1)],
  });
  assert.equal(counted.status, 413);

  const chunked = await exchange(port, {
    method: 'POST',
    headers: { 'transfer-encoding': 'chunked' },
    chunks: [Buffer.alloc(maxBodyBytes), Buffer.alloc(1)],
  });
  assert.equal(chunked.status, 413);
  assert.equal(calls, 1);
});

test('an unexpected handler failure is reported generically', async t => {
  const detail = 'private fixture error';
  const port = await listen(t, async () => { throw new Error(detail); });
  const result = await exchange(port);
  assert.equal(result.status, 500);
  assert.ok(result.body.length > 0);
  assert.ok(!result.body.includes(detail));
});

test('only a few large uploads are held at once; small requests go on', async t => {
  const port = await listen(t, async () => new Response('ok'));
  const open = Array.from({ length: 20 }, () => {
    const upload = request({ host: '127.0.0.1', port, method: 'POST', path: '/v1/files', agent: false });
    upload.on('error', () => {});
    upload.write('x');
    return upload;
  });
  t.after(() => open.forEach(u => u.destroy()));
  let full;
  for (let i = 0; i < 50 && full?.status !== 503; i++) full = await exchange(port, { method: 'POST', path: '/v1/files', chunks: ['x'] });
  assert.equal(full.status, 503);
  assert.equal((await exchange(port, { method: 'POST', path: '/v1/incidents', chunks: ['{}'] })).status, 200);
  open.forEach(u => u.destroy());
  let after;
  for (let i = 0; i < 50 && after?.status !== 200; i++) after = await exchange(port, { method: 'POST', path: '/v1/files', chunks: ['x'] });
  assert.equal(after.status, 200, 'a dropped upload gives its place back');
});

test('a large upload with no sign-in is refused before its body is read', async t => {
  const server = createHttpServer(async () => new Response('ok'), async request => request.headers.has('authorization'));
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => { server.closeAllConnections(); server.close(); });
  const port = server.address().port;
  const status = await new Promise((resolve, reject) => {
    const upload = request({ host: '127.0.0.1', port, method: 'POST', path: '/v1/files', agent: false }, r => { resolve(r.statusCode); upload.destroy(); });
    upload.on('error', reject);
    upload.write('x'); // never finished
  });
  assert.equal(status, 401);
  assert.equal((await exchange(port, { method: 'POST', path: '/v1/files', headers: { authorization: 'x' }, chunks: ['x'] })).status, 200);
});
