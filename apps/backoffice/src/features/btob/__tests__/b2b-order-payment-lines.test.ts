// Fiche commande B2B (lot D) : lignes « Payments received » depuis les imputations.
import { describe, expect, it } from 'vitest';
import { toOrderPaymentLines, toVoidedOrderPaymentLines } from '../hooks/useB2bOrderDetail';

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
      { allocationId: 'al1', amount: 150000, kind: 'payment', number: 'PAY-0001', date: '2026-11-01T03:00:00Z', method: 'transfer', voided: false },
      { allocationId: 'al2', amount: 5000, kind: 'adjustment', number: null, date: '2026-11-03T03:00:00Z', method: null, voided: false },
    ]);
  });

  // Revue 2026-12-16 M9 : le règlement annulé reste visible, marqué annulé.
  it('garde un règlement annulé avec le montant qu’il appliquait à cette facture', () => {
    const lines = toVoidedOrderPaymentLines([
      {
        id: 'p9', payment_number: 'PAY-0009', method: 'cash', paid_at: '2026-11-05T03:00:00Z',
        created_at: '2026-11-05T03:01:00Z',
        allocation: [{ invoice_id: 'o1', amount_applied: 70000 }, { invoice_id: 'o2', amount_applied: 1 }],
      },
      { id: 'p8', payment_number: 'PAY-0008', method: 'cash', paid_at: null, created_at: 'x', allocation: [{ invoice_id: 'o2', amount_applied: 5 }] },
      { id: 'p7', payment_number: 'PAY-0007', method: 'cash', paid_at: null, created_at: 'x', allocation: null },
    ], 'o1');
    expect(lines).toEqual([
      { allocationId: 'voided-p9', amount: 70000, kind: 'payment', number: 'PAY-0009', date: '2026-11-05T03:00:00Z', method: 'cash', voided: true },
    ]);
  });
});
