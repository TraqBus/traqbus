import { describe, expect, it } from 'vitest';
import { csvOf } from './InvitePanel.tsx';

describe('invite CSV', () => {
  it('opens safely in Excel: BOM, quoted cells, no formulas, phones and 007 kept as text', () => {
    const invitation = { id: 'i', role: 'crew' as const, studentId: null, rosterNumber: '007', phone: '+919876543210', name: '=HYPERLINK("x") "Ram"',
      status: 'pending' as const, createdAt: '', createdBy: '', expiresAt: '2026-12-26T05:00:00Z', claimedAt: null, revokedAt: null };
    const csv = csvOf([{ invitation, code: 'AB12-CD34-EF56' }]);
    expect(csv.startsWith('﻿role,roll,phone,name,code,valid_until\r\n')).toBe(true);
    expect(csv).toContain(`"crew","'007","'+919876543210","'=HYPERLINK(""x"") ""Ram""","AB12-CD34-EF56","2026-12-26"\r\n`);
  });
});
