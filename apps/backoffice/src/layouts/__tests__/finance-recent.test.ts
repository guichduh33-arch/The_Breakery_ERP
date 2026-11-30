// Lot F4-07 (audit Finance 2026-11-30) — « Recently viewed » du panneau Finance.

import { afterEach, describe, expect, it, vi } from 'vitest';
import { NAV_DOMAINS, visibleDomains } from '../nav.js';
import {
  FINANCE_RECENT_KEY,
  financeRecentTarget,
  pushFinanceRecent,
  readFinanceRecent,
} from '../financeRecent.js';

afterEach(() => {
  localStorage.clear();
  vi.restoreAllMocks();
});

describe('finance recently viewed', () => {
  it('keeps finance pages without their filters, and journal entries', () => {
    expect(financeRecentTarget(NAV_DOMAINS, '/backoffice/finance/pb1', '?month=10')).toBe('/backoffice/finance/pb1');
    expect(financeRecentTarget(NAV_DOMAINS, '/backoffice/accounting/journal-entries', '?entry=JE-2026-0001&start=2026-11-01'))
      .toBe('/backoffice/accounting/journal-entries?entry=JE-2026-0001');
    expect(financeRecentTarget(NAV_DOMAINS, '/backoffice/orders', '')).toBeNull();
    expect(financeRecentTarget(NAV_DOMAINS, '/backoffice/expenses/e-1', '')).toBeNull();
  });

  it('lists the five most recent, newest first, without duplicates, with menu labels', () => {
    for (const to of [
      '/backoffice/finance/pb1', '/backoffice/accounting/cash', '/backoffice/finance/pb1',
      '/backoffice/accounting', '/backoffice/expenses', '/backoffice/finance/payables',
      '/backoffice/accounting/journal-entries?entry=JE-7',
    ]) pushFinanceRecent(to);
    expect(readFinanceRecent(NAV_DOMAINS).map((r) => r.label)).toEqual([
      'Entry JE-7', 'Payables', 'Expenses', 'Finance overview', 'PB1 return',
    ]);
  });

  it('hides an entry the profile can no longer open', () => {
    pushFinanceRecent('/backoffice/finance/pb1');
    pushFinanceRecent('/backoffice/expenses');
    const visible = visibleDomains(NAV_DOMAINS, () => false);
    expect(readFinanceRecent(visible).map((r) => r.to)).toEqual(['/backoffice/expenses']);
  });

  it('tolerates a corrupt value and a storage that throws', () => {
    localStorage.setItem(FINANCE_RECENT_KEY, '{not json');
    expect(readFinanceRecent(NAV_DOMAINS)).toEqual([]);
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => { throw new Error('blocked'); });
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw new Error('blocked'); });
    expect(() => pushFinanceRecent('/backoffice/finance/pb1')).not.toThrow();
    expect(readFinanceRecent(NAV_DOMAINS)).toEqual([]);
  });
});
