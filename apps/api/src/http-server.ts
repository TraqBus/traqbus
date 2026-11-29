import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import type { ReadableStream as NodeReadableStream } from 'node:stream/web';

const bodyLimit = 16_384;
const internalOrigin = 'http://traqbus.internal';
type Handler = (request: Request) => Promise<Response>;

async function readBody(incoming: IncomingMessage): Promise<Uint8Array<ArrayBuffer> | undefined> {
  const declaredLength = incoming.headers['content-length'];
  if (declaredLength && Number(declaredLength) > bodyLimit) return undefined;

  // Closing the connection after a 413 lets the response reach the client before the stream is destroyed.
  let body: Uint8Array<ArrayBuffer> | undefined;
  let size = 0;
  for await (const chunk of incoming.iterator({ destroyOnReturn: false }) as AsyncIterable<Buffer>) {
    if (size + chunk.byteLength > bodyLimit) return undefined;
    body ??= new Uint8Array(bodyLimit);
    body.set(chunk, size);
    size += chunk.byteLength;
  }
  return body?.subarray(0, size) ?? new Uint8Array();
}

function writeError(outgoing: ServerResponse, status: number, message: string): void {
  outgoing.writeHead(status, {
    'cache-control': 'no-store',
    'content-type': 'application/json; charset=utf-8',
    connection: 'close',
  });
  outgoing.end(JSON.stringify({ error: message }));
}

function fetchRequest(incoming: IncomingMessage, target: string, method: string,
  body: Uint8Array<ArrayBuffer>, signal: AbortSignal): Request {
  const headers = new Headers();
  for (const [name, values] of Object.entries(incoming.headersDistinct)) {
    if (name === 'host' || name === 'connection' || name === 'transfer-encoding') continue;
    for (const value of values ?? []) headers.append(name, value);
  }

  return new Request(internalOrigin + target, {
    method,
    headers,
    body: method === 'GET' || method === 'HEAD' || body.byteLength === 0 ? undefined : body,
    signal,
  });
}

async function sendResponse(outgoing: ServerResponse, response: Response, method: string): Promise<void> {
  outgoing.statusCode = response.status;
  for (const [name, value] of response.headers) {
    if (name === 'set-cookie' || name === 'connection' || name === 'transfer-encoding') continue;
    outgoing.setHeader(name, value);
  }
  const cookies = response.headers.getSetCookie();
  if (cookies.length) outgoing.setHeader('set-cookie', cookies);
  if (!response.body || method === 'HEAD') {
    outgoing.end();
    await response.body?.cancel();
    return;
  }
  // Node and TypeScript describe the same runtime Web Stream with different BYOB types.
  const body = response.body as unknown as NodeReadableStream<Uint8Array>;
  await pipeline(Readable.fromWeb(body), outgoing);
}

export function createHttpServer(handler: Handler) {
  return createServer(async (incoming, outgoing) => {
    const abort = new AbortController();
    outgoing.once('close', () => {
      if (!outgoing.writableFinished) abort.abort();
    });

    try {
      const { url: target, method } = incoming;
      if (!method || !target?.startsWith('/') || target.startsWith('//') || /[\\#]/.test(target)) {
        writeError(outgoing, 400, 'Invalid request target');
        return;
      }
      const body = await readBody(incoming);
      if (abort.signal.aborted || outgoing.destroyed) return;
      if (!body) {
        writeError(outgoing, 413, 'Request body too large');
        return;
      }

      let request: Request;
      try {
        request = fetchRequest(incoming, target, method, body, abort.signal);
      } catch {
        writeError(outgoing, 400, 'Invalid request');
        return;
      }
      const response = await handler(request);
      if (abort.signal.aborted || outgoing.destroyed) {
        await response.body?.cancel();
        return;
      }
      await sendResponse(outgoing, response, method);
    } catch {
      if (outgoing.destroyed || abort.signal.aborted) return;
      if (outgoing.headersSent) outgoing.destroy();
      else writeError(outgoing, 500, 'Unexpected error');
    }
  });
}
