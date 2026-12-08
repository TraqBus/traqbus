import { describe, expect, it } from 'vitest';
import { move, parseLocation, reversedCopy } from './routes-model.ts';

describe('route editor helpers', () => {
  it('parses pasted map coordinates and rejects junk', () => {
    expect(parseLocation('28.6139, 77.2090')).toEqual({ lat: 28.6139, lng: 77.209 });
    expect(parseLocation(' 28.6139 77.2090 ')).toEqual({ lat: 28.6139, lng: 77.209 });
    expect(parseLocation('91, 77')).toBeNull();
    expect(parseLocation('0, 0')).toBeNull();
    expect(parseLocation('28.6')).toBeNull();
    expect(parseLocation('Park Gate')).toBeNull();
  });
  it('the return copy reverses stops, and copying a return gives the plain name back', () => {
    const r = { id: 'a', name: 'Morning A', version: 2, stops: [{ id: 'x', name: 'X', lat: 1, lng: 2 }, { id: 'y', name: 'Y', lat: 3, lng: 4 }] };
    const copy = reversedCopy(r);
    expect(copy.name).toBe('Morning A (return)');
    expect(copy.stops.map(s => s.id)).toEqual(['y', 'x']);
    expect(copy.version).toBeUndefined();
    expect(reversedCopy({ ...r, name: 'Morning A (return)' }).name).toBe('Morning A');
  });
  it('move ignores out-of-range targets', () => {
    expect(move([1, 2, 3], 0, -1)).toEqual([1, 2, 3]);
    expect(move([1, 2, 3], 0, 1)).toEqual([2, 1, 3]);
  });
});
