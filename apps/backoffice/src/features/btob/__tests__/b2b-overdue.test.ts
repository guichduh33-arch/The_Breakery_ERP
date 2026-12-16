// Règle unique « en retard » B2B (lot D) : échéance = jour métier de la facture
// + délai client (30 j par défaut), en retard seulement APRÈS l'échéance.
import { describe, expect, it } from 'vitest';
import {
  addIsoDays,
  b2bDaysLate,
  b2bDisplayDueDate,
  b2bOverdueDueDate,
  b2bOverdueOrFilter,
  B2B_OVERDUE_ORDER_STATUS,
  effectiveTermsDays,
  isB2bInvoiceOverdue,
} from '../b2bOverdue';

const C1 = '11111111-1111-4111-8111-111111111111';
const C2 = '22222222-2222-4222-8222-222222222222';
const C3 = '33333333-3333-4333-8333-333333333333';

describe('b2bOverdue', () => {
  it('additionne des jours calendaires, fin de mois comprise', () => {
    expect(addIsoDays('2026-01-31', 1)).toBe('2026-02-01');
    expect(addIsoDays('2026-03-01', -1)).toBe('2026-02-28');
  });

  it('applique 30 j quand le client n’a pas de délai valable', () => {
    expect(effectiveTermsDays(null)).toBe(30);
    expect(effectiveTermsDays(undefined)).toBe(30);
    expect(effectiveTermsDays(-3)).toBe(30);
    expect(effectiveTermsDays(7)).toBe(7);
    expect(effectiveTermsDays(0)).toBe(0);
  });

  it('affiche « — » (null) sans délai, mais le retard compte 30 j', () => {
    expect(b2bDisplayDueDate('2026-09-10T02:00:00Z', null)).toBeNull();
    expect(b2bDisplayDueDate('2026-09-10T02:00:00Z', 30)).toBe('2026-10-10');
    expect(b2bOverdueDueDate('2026-09-10T02:00:00Z', null)).toBe('2026-10-10');
  });

  it('prend le jour métier WITA de la facture, pas le jour UTC', () => {
    // 20:00 UTC le 9 = 04:00 WITA le 10.
    expect(b2bDisplayDueDate('2026-09-09T20:00:00Z', 1)).toBe('2026-09-11');
  });

  it('le jour d’échéance n’est pas en retard, le lendemain l’est', () => {
    const inv = { invoice_date: '2026-09-10T02:00:00Z', outstanding: 100 };
    expect(isB2bInvoiceOverdue(inv, 30, '2026-10-10')).toBe(false);
    expect(isB2bInvoiceOverdue(inv, 30, '2026-10-11')).toBe(true);
    expect(b2bDaysLate(inv, 30, '2026-10-13')).toBe(3);
    expect(b2bDaysLate(inv, 30, '2026-10-10')).toBe(0);
  });

  it('une facture soldée n’est jamais en retard', () => {
    const inv = { invoice_date: '2026-01-01T02:00:00Z', outstanding: '0' };
    expect(isB2bInvoiceOverdue(inv, 7, '2026-12-01')).toBe(false);
  });

  it('groupe les clients par délai effectif dans le filtre PostgREST', () => {
    const f = b2bOverdueOrFilter(
      [
        { id: C1, b2b_payment_terms_days: 30 },
        { id: C2, b2b_payment_terms_days: 7 },
        { id: C3, b2b_payment_terms_days: null },
      ],
      '2026-12-16',
    );
    // 7 j : minuit WITA du 2026-12-09 = 2026-12-08T16:00Z ; 30 j : 2026-11-16 → 2026-11-15T16:00Z.
    expect(f).toBe(
      `and(customer_id.in.(${C2}),invoice_date.lt."2026-12-08T16:00:00.000Z"),`
      + `and(customer_id.in.(${C1},${C3}),invoice_date.lt."2026-11-15T16:00:00.000Z")`,
    );
  });

  it('rend null sans client et écarte les identifiants mal formés', () => {
    expect(b2bOverdueOrFilter([], '2026-12-16')).toBeNull();
    expect(b2bOverdueOrFilter([{ id: 'x),or(true' }], '2026-12-16')).toBeNull();
  });

  // Revue 2026-12-16 M13 : même population que get_ar_aging_v2 (b2b_pending).
  it('seule une facture b2b_pending peut être en retard, comme get_ar_aging_v2', () => {
    const base = { invoice_date: '2026-01-01T02:00:00Z', outstanding: 500 };
    expect(B2B_OVERDUE_ORDER_STATUS).toBe('b2b_pending');
    expect(isB2bInvoiceOverdue({ ...base, order_status: 'b2b_pending' }, 7, '2026-12-01')).toBe(true);
    expect(isB2bInvoiceOverdue({ ...base, order_status: 'completed' }, 7, '2026-12-01')).toBe(false);
    expect(isB2bInvoiceOverdue({ ...base, order_status: 'voided' }, 7, '2026-12-01')).toBe(false);
    expect(b2bDaysLate({ ...base, order_status: 'completed' }, 7, '2026-12-01')).toBe(0);
  });

  it('borne au jour Makassar : une facture de 23:30 WITA appartient à son jour', () => {
    // 15:30 UTC le 10 = 23:30 WITA le 10 → échéance à 7 j le 17, en retard le 18.
    const inv = { invoice_date: '2026-09-10T15:30:00Z', outstanding: 1, order_status: 'b2b_pending' };
    expect(isB2bInvoiceOverdue(inv, 7, '2026-09-17')).toBe(false);
    expect(isB2bInvoiceOverdue(inv, 7, '2026-09-18')).toBe(true);
  });
});
