// Fiche commande B2B (lot D) : lignes « Payments received » depuis les imputations.
import { describe, expect, it } from 'vitest';
import { toOrderPaymentLines } from '../hooks/useB2bOrderDetail';

describe('toOrderPaymentLines', () => {
  it('distingue règlement et ajustement imputé', () => {
    const lines = toOrderPaymentLines([
      {
        id: 'al1', amount_applied: '150000', created_at: '2026-11-02T03:00:00Z',
        payment: { payment_number: 'PAY-0001', method: 'transfer', paid_at: '2026-11-01T03:00:00Z' },
        adjustment: null,
      },
      {
        id: 'al2', amount_applied: 5000, created_at: '2026-11-04T03:00:00Z',
        payment: null, adjustment: { created_at: '2026-11-03T03:00:00Z' },
      },
    ]);
    expect(lines).toEqual([
      { allocationId: 'al1', amount: 150000, kind: 'payment', number: 'PAY-0001', date: '2026-11-01T03:00:00Z', method: 'transfer' },
      { allocationId: 'al2', amount: 5000, kind: 'adjustment', number: null, date: '2026-11-03T03:00:00Z', method: null },
    ]);
  });
});
