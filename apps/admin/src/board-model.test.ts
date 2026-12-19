import { describe, expect, it } from 'vitest';
import type { TripRow } from './api.ts';
import { boardCounts, boardOrder, dueTime, needOf, schoolClock } from './board-model.ts';

const trip = (over: Partial<TripRow>): TripRow => ({ tripId: 't', status: 'scheduled', studentIds: [], ...over } as TripRow);

describe('Today board', () => {
  it('reads the clock at the school, not on the device', () => {
    expect(schoolClock(new Date('2026-12-19T18:35:00Z'))).toBe('00:05');
  });
  it('flags a lost bus, and a trip that should have started more than 5 minutes ago', () => {
    expect(needOf(trip({ status: 'active', signalLost: true }), '07:00')).toBe('lost');
    expect(needOf(trip({ plannedStart: '07:00' }), '07:04')).toBeNull();
    expect(needOf(trip({ plannedStart: '07:00' }), '07:05')).toBe('notStarted');
  });
  it('waits out a reported delay, and never flags another day, a finished trip or one with no time', () => {
    const delay = { minutes: 20 } as TripRow['delay'];
    expect(dueTime(trip({ plannedStart: '06:50', delay }))).toBe('07:10');
    expect(needOf(trip({ plannedStart: '07:00', delay }), '07:20')).toBeNull();
    expect(needOf(trip({ plannedStart: '07:00', delay }), '07:25')).toBe('notStarted');
    expect(needOf(trip({ plannedStart: '07:00' }), null)).toBeNull();
    expect(needOf(trip({ status: 'completed', plannedStart: '07:00', signalLost: true }), '09:00')).toBeNull();
    expect(needOf(trip({}), '09:00')).toBeNull();
  });
  it('lists lost buses first, then late trips, then by time, and counts them', () => {
    const trips = [trip({ tripId: 'none' }), trip({ tripId: 'late', plannedStart: '07:50' }), trip({ tripId: 'early', plannedStart: '07:30', status: 'completed' }),
      trip({ tripId: 'lost', plannedStart: '07:40', status: 'active', signalLost: true }),
      trip({ tripId: 'overdue', plannedStart: '07:20' })];
    expect(boardOrder(trips, '07:45').map(t => t.tripId)).toEqual(['lost', 'overdue', 'early', 'late', 'none']);
    expect(boardCounts(trips, '07:45')).toEqual({ lost: 1, late: 1, noTime: 1, active: 1, scheduled: 3, completed: 1, cancelled: 0 });
  });
});
