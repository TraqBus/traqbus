import type { Notifier, PushMessage, PushResult } from './outbox.ts';

const ENDPOINT = 'https://exp.host/--/api/v2/push/send';
const CHUNK = 100; // Expo's documented per-request limit.

// Expo push service: one API for FCM (Android) and APNs (iOS).
export function expoNotifier({ accessToken, fetchImpl = globalThis.fetch, timeoutMs = 10_000 }:
  { accessToken?: string; fetchImpl?: typeof fetch; timeoutMs?: number } = {}): Notifier {
  return {
    async send(messages) {
      const results: PushResult[] = [];
      for (let i = 0; i < messages.length; i += CHUNK) {
        const chunk = messages.slice(i, i + CHUNK);
        const response = await fetchImpl(ENDPOINT, {
          method: 'POST',
          headers: { 'content-type': 'application/json', accept: 'application/json',
            ...(accessToken ? { authorization: `Bearer ${accessToken}` } : {}) },
          body: JSON.stringify(chunk.map((m: PushMessage) => ({ ...m, sound: 'default', priority: 'high' }))),
          signal: AbortSignal.timeout(timeoutMs),
        });
        if (!response.ok) throw new Error(`Expo push failed (${response.status})`);
        const { data } = (await response.json()) as { data?: Array<{ status: string; message?: string; details?: { error?: string } }> };
        if (!Array.isArray(data) || data.length !== chunk.length) throw new Error('Expo push returned an unexpected response');
        for (const ticket of data) {
          results.push(ticket.status === 'ok' ? { ok: true }
            : { ok: false, unregistered: ticket.details?.error === 'DeviceNotRegistered', error: ticket.details?.error ?? ticket.message ?? 'error' });
        }
      }
      return results;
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
