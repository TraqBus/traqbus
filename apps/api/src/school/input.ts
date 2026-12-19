// What the school endpoints share: reading fields from a request, and the shape of one endpoint.
import type { Pool, PoolClient } from 'pg';
import { normalizePhone } from '../roster/plan.ts';
import { TripProblem } from '../trips/postgres.ts';
import type { SchoolActor } from '../trips/trip.ts';
import { isId, isServiceDate } from '../trips/validation.ts';

export const TODAY = "(now() AT TIME ZONE 'Asia/Kolkata')::date";
type Body = Record<string, unknown>;
export function bad(message: string): never { throw new TripProblem(400, message); }
export const missing = (): never => { throw new TripProblem(404, 'Not found'); };
// Trimmed text, or null when empty. Newlines are kept only where a paragraph makes sense.
export function text(value: unknown, label: string, max: number): string | null {
  if (value === undefined || value === null) return null;
  if (typeof value !== 'string' || value.length > max || /[\u0000-\u0008\u000b-\u001f\u007f]/u.test(value.replaceAll('\r\n', '\n'))) return bad(`${label} must be text of at most ${max} characters`);
  return value.trim() || null;
}
export const need = (value: unknown, label: string, max: number) => text(value, label, max) ?? bad(`${label} is required`);
export function pick(value: unknown, options: string[], label: string): string {
  return typeof value === 'string' && options.includes(value) ? value : bad(`${label} must be one of: ${options.join(', ')}`);
}
export function mobile(value: unknown, label: string): string | null {
  const raw = text(value, label, 20);
  return raw === null ? null : normalizePhone(raw) ?? bad(`${label} must be a 10-digit Indian mobile number`);
}
// A school line can be a landline or a short number, so only its shape is checked.
export function line(value: unknown, label: string): string | null {
  const raw = text(value, label, 24)?.replace(/[\s\-().]/g, '') ?? null;
  return raw === null || /^\+?\d{3,15}$/.test(raw) ? raw : bad(`${label} must be a phone number`);
}
export function day(value: unknown, label: string): string | null {
  if (value === undefined || value === null || value === '') return null;
  return isServiceDate(value) ? value : bad(`${label} must be a date (YYYY-MM-DD)`);
}
export const optionalId = (value: unknown, label: string): string | null =>
  value === undefined || value === null || value === '' ? null : isId(value) ? value : bad(`Invalid ${label}`);

export async function transaction<T>(pool: Pool, work: (client: PoolClient) => Promise<T>): Promise<T> {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const value = await work(client);
    await client.query('COMMIT');
    return value;
  } catch (error) {
    await client.query('ROLLBACK').catch(() => {});
    throw error;
  } finally {
    client.release();
  }
}

export type Call = { pool: Pool; actor: SchoolActor; id: string; request: Request; query: URLSearchParams };
export type Row = [method: string, path: RegExp, roles: SchoolActor['role'][], run: (c: Call) => Promise<unknown>];
export const office: SchoolActor['role'][] = ['dispatcher'];
const ID = '([A-Za-z0-9_-]{1,100})';
export const path = (p: string) => new RegExp(`^/v1/${p.replace(':id', ID)}$`);
