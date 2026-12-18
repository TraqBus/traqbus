// On-device persistence: the fix queue and the active trip survive app kills and reboots.
import * as SQLite from 'expo-sqlite';
import type { FixStore, QueuedFix } from '../../../packages/capture/src/durable.ts';
import type { MarkStorage } from '../../../packages/api-client/src/boarding.ts';
import type { Mark } from '../../../packages/api-client/src/index.ts';

export type ActiveTrip = {
  tripId: string; captureSession: string; school: string; user: string;
  lastCapturedAt: number; lastSentAt: number | null;
  // Set when uploads are rejected with 401 so the UI can ask the crew to sign in again.
  authRequired?: boolean;
};

let opened: Promise<SQLite.SQLiteDatabase> | null = null;
function db(): Promise<SQLite.SQLiteDatabase> {
  opened ??= (async () => {
    const d = await SQLite.openDatabaseAsync('traqbus-crew.db');
    await d.execAsync(`
      PRAGMA journal_mode = WAL;
      CREATE TABLE IF NOT EXISTS fixes (session TEXT NOT NULL, sequence INTEGER NOT NULL, body TEXT NOT NULL, PRIMARY KEY (session, sequence));
      CREATE TABLE IF NOT EXISTS sequences (session TEXT PRIMARY KEY, last INTEGER NOT NULL);
      CREATE TABLE IF NOT EXISTS active_trip (id INTEGER PRIMARY KEY CHECK (id = 1), body TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS marks (trip TEXT PRIMARY KEY, body TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS settings (key TEXT PRIMARY KEY, value TEXT NOT NULL);
    `);
    return d;
  })();
  return opened;
}

// Small device settings (the crew member's language).
export async function loadSetting(key: string): Promise<string | null> {
  return (await (await db()).getFirstAsync<{ value: string }>('SELECT value FROM settings WHERE key = ?', [key]))?.value ?? null;
}
export async function saveSetting(key: string, value: string): Promise<void> {
  await (await db()).runAsync('INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT (key) DO UPDATE SET value = excluded.value', [key, value]);
}

// The stored body is the exact JSON that is sent, so retries are byte-identical.
export const sqliteFixStore: FixStore = {
  async lastSequence(session) {
    const row = await (await db()).getFirstAsync<{ last: number }>('SELECT last FROM sequences WHERE session = ?', [session]);
    return row?.last ?? 0;
  },
  async append(session, fix) {
    const d = await db();
    await d.withTransactionAsync(async () => {
      await d.runAsync('INSERT INTO fixes (session, sequence, body) VALUES (?, ?, ?)', [session, fix.sequence, JSON.stringify(fix)]);
      await d.runAsync('INSERT INTO sequences (session, last) VALUES (?, ?) ON CONFLICT (session) DO UPDATE SET last = excluded.last', [session, fix.sequence]);
    });
  },
  async head(session) {
    const row = await (await db()).getFirstAsync<{ body: string }>('SELECT body FROM fixes WHERE session = ? ORDER BY sequence LIMIT 1', [session]);
    return row ? (JSON.parse(row.body) as QueuedFix) : null;
  },
  async remove(session, sequence) {
    await (await db()).runAsync('DELETE FROM fixes WHERE session = ? AND sequence = ?', [session, sequence]);
  },
  async pending(session) {
    const row = await (await db()).getFirstAsync<{ n: number }>('SELECT count(*) AS n FROM fixes WHERE session = ?', [session]);
    return row?.n ?? 0;
  },
};

// The trip is over on the server, so its queued fixes can never be accepted.
export async function dropFixes(session: string): Promise<void> {
  await (await db()).runAsync('DELETE FROM fixes WHERE session = ?', [session]);
}

export async function loadActiveTrip(): Promise<ActiveTrip | null> {
  const row = await (await db()).getFirstAsync<{ body: string }>('SELECT body FROM active_trip WHERE id = 1');
  return row ? (JSON.parse(row.body) as ActiveTrip) : null;
}
export async function saveActiveTrip(trip: ActiveTrip | null): Promise<void> {
  const d = await db();
  if (trip) await d.runAsync('INSERT INTO active_trip (id, body) VALUES (1, ?) ON CONFLICT (id) DO UPDATE SET body = excluded.body', [JSON.stringify(trip)]);
  else await d.runAsync('DELETE FROM active_trip WHERE id = 1');
}

// Boarding marks not yet sent, per trip (ADR 0012). Small (one per tap), so stored as one list.
export const sqliteMarks = (tripId: string): MarkStorage => ({
  async load() {
    const row = await (await db()).getFirstAsync<{ body: string }>('SELECT body FROM marks WHERE trip = ?', [tripId]);
    return row ? (JSON.parse(row.body) as Mark[]) : [];
  },
  async save(marks) {
    const d = await db();
    if (marks.length) await d.runAsync('INSERT INTO marks (trip, body) VALUES (?, ?) ON CONFLICT (trip) DO UPDATE SET body = excluded.body', [tripId, JSON.stringify(marks)]);
    else await d.runAsync('DELETE FROM marks WHERE trip = ?', [tripId]);
  },
});
