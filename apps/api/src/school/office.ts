// What each office account may do (ADR 0019). One gate in front of every endpoint, so a new one is
// covered without remembering to ask: a viewer only reads, transport staff run the day, and only an
// admin changes the school's own settings or removes someone's access.
import type { Authenticate } from '../auth.ts';
import { TripProblem } from '../trips/postgres.ts';

const ADMIN_ONLY = /^\/v1\/(school$|members\/|compliance\/settings$)/;

export function officeGate(authenticate: Authenticate): Authenticate {
  return async request => {
    const actor = await authenticate(request);
    if (actor?.role !== 'dispatcher' || request.method === 'GET' || actor.office === 'admin') return actor;
    if (actor.office === 'transport' && !ADMIN_ONLY.test(new URL(request.url).pathname)) return actor;
    throw new TripProblem(403, actor.office === 'transport' ? 'Only an office admin can change this' : 'Your account can look but not change anything');
  };
}
