// Relevé B2B (lot D) : solde d'ouverture, ordre des mouvements et solde courant.
import { describe, expect, it } from 'vitest';
import { buildStatementLedger, closingBalance, openingBalance } from '../b2bStatementLedger';

const orders = [
  { invoice_id: 'i1', order_number: 'B2B-0001', invoice_number: 'INV-0001', invoice_date: '2026-11-05T02:00:00Z', invoice_total: 400 },
  { invoice_id: 'i2', order_number: 'B2B-0002', invoice_number: null, invoice_date: '2026-11-10T02:00:00Z', invoice_total: 100 },
];
const payments = [
  // Même instant que la facture i2 : le règlement doit venir APRÈS.
  { id: 'p1', payment_number: 'PAY-0001', paid_at: '2026-11-10T02:00:00Z', amount: 300 },
];
const adjustments = [
  { id: 'a1', created_at: '2026-11-10T02:00:00Z', delta: -20, reason: ' Damaged bread ' },
  { id: 'a2', created_at: '2026-11-12T02:00:00Z', delta: 5, reason: null },
];

describe('b2bStatementLedger', () => {
  it('calcule l’ouverture : factures − règlements + ajustements', () => {
    expect(openingBalance([500, 250], [400], [-50, 10])).toBe(310);
    expect(openingBalance([], [], [])).toBe(0);
  });

  it('trie par date puis facture, ajustement, règlement, avec le solde courant', () => {
    const ledger = buildStatementLedger(1000, orders, payments, adjustments);
    expect(ledger.map((l) => l.key)).toEqual(['o:i1', 'o:i2', 'a:a1', 'p:p1', 'a:a2']);
    expect(ledger.map((l) => l.balance)).toEqual([1400, 1500, 1480, 1180, 1185]);
    expect(closingBalance(1000, ledger)).toBe(1185);
  });

  it('libellés : numéro de facture sinon de commande, motif d’ajustement nettoyé', () => {
    const ledger = buildStatementLedger(0, orders, payments, adjustments);
    const byKey = new Map(ledger.map((l) => [l.key, l]));
    expect(byKey.get('o:i1')?.reference).toBe('INV-0001');
    expect(byKey.get('o:i2')?.reference).toBe('B2B-0002');
    expect(byKey.get('a:a1')).toMatchObject({ description: 'Balance adjustment: Damaged bread', charge: 0, credit: 20 });
    expect(byKey.get('a:a2')).toMatchObject({ description: 'Balance adjustment', charge: 5, credit: 0 });
  });

  it('sans ouverture connue, aucun solde n’est imprimé', () => {
    const ledger = buildStatementLedger(null, orders, payments, adjustments);
    expect(ledger.every((l) => l.balance === null)).toBe(true);
    expect(closingBalance(null, ledger)).toBeNull();
  });

  it('sans mouvement, la clôture vaut l’ouverture', () => {
    expect(closingBalance(42, [])).toBe(42);
  });

  // Revue 2026-12-16 I7.
  it('garde le règlement annulé à sa date et ajoute son annulation après lui', () => {
    const voided = [{ ...payments[0]!, voided_at: '2026-11-10T02:00:00Z' }];
    const voids = [{ id: 'p1', payment_number: 'PAY-0001', voided_at: '2026-11-10T02:00:00Z', amount: 300, void_reason: null }];
    const ledger = buildStatementLedger(0, orders, voided, [], voids);
    expect(ledger.map((l) => l.key)).toEqual(['o:i1', 'o:i2', 'p:p1', 'v:p1']);
    expect(ledger.map((l) => l.balance)).toEqual([400, 500, 200, 500]);
    expect(ledger[2]?.description).toBe('Payment received (voided later)');
    expect(ledger[3]).toMatchObject({ kind: 'payment_void', description: 'Payment voided', charge: 300, credit: 0 });
  });

  it('l’ouverture rajoute les annulations antérieures', () => {
    expect(openingBalance([500], [300, 100], [], [100])).toBe(200);
  });
});
