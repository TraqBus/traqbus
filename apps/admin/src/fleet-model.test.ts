import { describe, expect, it } from 'vitest';
import { seenText } from './FleetPanel.tsx';

describe('tracker last-seen wording', () => {
  const now = Date.parse('2026-12-10T08:00:00Z');
  const d = (lastSeenAt: string | null, revokedAt: string | null = null, activatedAt: string | null = '2026-12-01T00:00:00Z') => ({ id: 'x', kind: 'ais140' as const, lastSeenAt, revokedAt, activatedAt });
  it('flags silence over 10 minutes and units never heard from', () => {
    expect(seenText(d('2026-12-10T07:59:40Z'), now)).toEqual({ text: 'Last heard just now', warn: false });
    expect(seenText(d('2026-12-10T07:52:00Z'), now)).toEqual({ text: 'Last heard 8 min ago', warn: false });
    expect(seenText(d('2026-12-10T07:30:00Z'), now)).toEqual({ text: 'Last heard 30 min ago', warn: true });
    expect(seenText(d('2026-12-10T03:00:00Z'), now).text).toBe('Last heard 5 h ago');
    expect(seenText(d('2026-12-01T08:00:00Z'), now).text).toBe('Last heard 9 days ago');
    expect(seenText(d(null), now)).toEqual({ text: 'Never heard from', warn: true });
    expect(seenText(d(null, '2026-12-09T10:00:00Z'), now).warn).toBe(false);
    expect(seenText(d(null, null, null), now).text).toMatch(/^Waiting for Traqbus to confirm/);
  });
});
