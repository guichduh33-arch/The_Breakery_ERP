// apps/backoffice/src/features/btob/__tests__/b2b-statement.test.ts
//
// Relevé de compte B2B — la logique pure : bornes de période en jours métier,
// exclusion des commandes annulées, totaux, solde dû et tri du document.

import { describe, it, expect, vi } from 'vitest';
import {
  balanceDue,
  isIsoDay,
  isStatementOrder,
  orderTotals,
  paymentsTotal,
  resolveStatementPeriod,
  sortStatementOrders,
  sortStatementPayments,
  statementBounds,
  type B2bStatementOrder,
} from '../hooks/useB2bStatement.js';

function order(p: Partial<B2bStatementOrder>): B2bStatementOrder {
  return {
    invoice_id: 'o1', order_number: 'B2B-1', invoice_number: null,
    invoice_date: '2026-12-01T02:00:00+00:00', b2b_delivered_at: null,
    order_status: 'b2b_pending', invoice_total: 0, amount_paid: 0, outstanding: 0,
    ...p,
  };
}

const DEFAULTS = { from: '2026-12-01', to: '2026-12-02' };

describe('resolveStatementPeriod', () => {
  it('falls back to the default (current business month) when the URL has no dates', () => {
    expect(resolveStatementPeriod(null, null, DEFAULTS)).toEqual(DEFAULTS);
  });

  it('keeps valid URL dates', () => {
    expect(resolveStatementPeriod('2026-11-01', '2026-11-30', DEFAULTS))
      .toEqual({ from: '2026-11-01', to: '2026-11-30' });
  });

  it('ignores malformed or impossible dates', () => {
    expect(resolveStatementPeriod('2026-02-31', 'yesterday', DEFAULTS)).toEqual(DEFAULTS);
    expect(isIsoDay('2026-02-28')).toBe(true);
    expect(isIsoDay('2026-2-8')).toBe(false);
  });

  it('puts an inverted period back in order', () => {
    expect(resolveStatementPeriod('2026-11-30', '2026-11-01', DEFAULTS))
      .toEqual({ from: '2026-11-01', to: '2026-11-30' });
  });

  // 2026-11-30T17:00Z = 1ᵉʳ décembre 01:00 à Bali : encore novembre en UTC,
  // déjà décembre pour le métier. Le défaut doit suivre le métier.
  it('defaults to the business month, not the UTC/browser one', () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    try {
      vi.setSystemTime(new Date('2026-11-30T17:00:00Z'));
      expect(resolveStatementPeriod(null, null)).toEqual({ from: '2026-12-01', to: '2026-12-01' });
    } finally {
      vi.useRealTimers();
    }
  });
});

describe('statementBounds', () => {
  it('covers whole business days in Asia/Makassar (UTC+8), `to` inclusive', () => {
    const { startTs, endTs } = statementBounds({ from: '2026-12-01', to: '2026-12-31' });
    expect(startTs).toBe('2026-11-30T16:00:00.000Z');
    expect(endTs).toBe('2026-12-31T15:59:59.999Z');
  });
});

describe('orders in the statement', () => {
  it('excludes cancelled (voided) orders', () => {
    expect(isStatementOrder({ order_status: 'voided' })).toBe(false);
    expect(isStatementOrder({ order_status: 'b2b_pending' })).toBe(true);
    expect(isStatementOrder({ order_status: 'completed' })).toBe(true);
  });

  it('sums total, paid and outstanding', () => {
    const rows = [
      order({ invoice_id: 'a', invoice_total: 1_000_000, amount_paid: 400_000, outstanding: 600_000 }),
      order({ invoice_id: 'b', invoice_total: 250_000, amount_paid: 250_000, outstanding: 0 }),
    ];
    expect(orderTotals(rows)).toEqual({ total: 1_250_000, paid: 650_000, outstanding: 600_000 });
    expect(orderTotals([])).toEqual({ total: 0, paid: 0, outstanding: 0 });
  });

  it('sorts by date ascending, then by id', () => {
    const rows = [
      order({ invoice_id: 'z', invoice_date: '2026-12-02T01:00:00+00:00' }),
      order({ invoice_id: 'b', invoice_date: '2026-12-01T01:00:00+00:00' }),
      order({ invoice_id: 'a', invoice_date: '2026-12-01T01:00:00+00:00' }),
    ];
    expect(sortStatementOrders(rows).map((r) => r.invoice_id)).toEqual(['a', 'b', 'z']);
  });
});

describe('payments and balance', () => {
  it('sums payments and sorts them by date then id', () => {
    const rows = [
      { id: 'p2', payment_number: 'PAY-2', paid_at: '2026-12-02T00:00:00Z', method: 'cash', reference: null, amount: 100_000 },
      { id: 'p1', payment_number: 'PAY-1', paid_at: '2026-12-01T00:00:00Z', method: 'transfer', reference: 'TRX', amount: 50_000 },
    ];
    expect(paymentsTotal(rows)).toBe(150_000);
    expect(sortStatementPayments(rows).map((r) => r.id)).toEqual(['p1', 'p2']);
  });

  it('balance due counts only positive outstanding on non-cancelled orders', () => {
    expect(balanceDue([
      { order_status: 'b2b_pending', outstanding: 600_000 },
      { order_status: 'completed', outstanding: 0 },
      { order_status: 'voided', outstanding: 999_000 },
      { order_status: 'completed', outstanding: -5 },
      { order_status: 'completed', outstanding: 100_000 },
    ])).toBe(700_000);
  });
});
