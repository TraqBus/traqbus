import type { Notifier, PushMessage, PushResult } from './outbox.ts';

const ENDPOINT = 'https://exp.host/--/api/v2/push/send';
const RECEIPTS = 'https://exp.host/--/api/v2/push/getReceipts';
const CHUNK = 100; // Expo's documented per-request limit.

type Ticket = { status: string; id?: string; message?: string; details?: { error?: string } };
const resultOf = (t: Ticket): PushResult => t.status === 'ok'
  ? { ok: true, ...(typeof t.id === 'string' ? { ticketId: t.id } : {}) }
  : { ok: false, unregistered: t.details?.error === 'DeviceNotRegistered', error: t.details?.error ?? t.message ?? 'error' };

// Expo push service: one API for FCM (Android) and APNs (iOS).
export function expoNotifier({ accessToken, fetchImpl = globalThis.fetch, timeoutMs = 10_000 }:
  { accessToken?: string; fetchImpl?: typeof fetch; timeoutMs?: number } = {}): Notifier {
  const headers = { 'content-type': 'application/json', accept: 'application/json',
    ...(accessToken ? { authorization: `Bearer ${accessToken}` } : {}) };
  return {
    async send(messages) {
      const results: PushResult[] = [];
      for (let i = 0; i < messages.length; i += CHUNK) {
        const chunk = messages.slice(i, i + CHUNK);
        const response = await fetchImpl(ENDPOINT, {
          method: 'POST',
          headers,
          body: JSON.stringify(chunk.map((m: PushMessage) => ({ ...m, sound: 'default', priority: 'high' }))),
          signal: AbortSignal.timeout(timeoutMs),
        });
        if (!response.ok) throw new Error(`Expo push failed (${response.status})`);
        const { data } = (await response.json()) as { data?: Ticket[] };
        if (!Array.isArray(data) || data.length !== chunk.length) throw new Error('Expo push returned an unexpected response');
        results.push(...data.map(resultOf));
      }
      return results;
    },
    // Receipts not ready yet are simply absent from the answer.
    async receipts(ticketIds) {
      const response = await fetchImpl(RECEIPTS, { method: 'POST', headers, body: JSON.stringify({ ids: ticketIds }), signal: AbortSignal.timeout(timeoutMs) });
      if (!response.ok) throw new Error(`Expo receipts failed (${response.status})`);
      const { data } = (await response.json()) as { data?: Record<string, Ticket> };
      if (!data || typeof data !== 'object' || Array.isArray(data)) throw new Error('Expo receipts returned an unexpected response');
      return Object.fromEntries(Object.entries(data).map(([id, receipt]) => [id, resultOf(receipt)]));
    },
  };
}

// Development: log instead of sending.
export function logNotifier(log: (entry: Record<string, unknown>) => void): Notifier {
  return {
    async send(messages) {
      for (const m of messages) log({ msg: 'push (not sent)', title: m.title, data: m.data });
      return messages.map(() => ({ ok: true as const }));
    },
  };
}
