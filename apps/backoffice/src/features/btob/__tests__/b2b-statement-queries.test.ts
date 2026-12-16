// apps/backoffice/src/features/btob/__tests__/b2b-statement-queries.test.ts
//
// Relevé de compte B2B — les REQUÊTES elles-mêmes. Le client Supabase est
// remplacé par un constructeur qui enregistre chaque appel : retirer un filtre
// (annulées, bornes de période, reste dû > 0, type de client) ou la détection
// de plafond fait échouer ce fichier.

import { describe, it, expect, vi, beforeEach } from 'vitest';
import { B2B_STATEMENT_CAP, fetchB2bStatement } from '../hooks/useB2bStatement.js';

interface Call { method: string; args: unknown[] }
interface Recorded { table: string; calls: Call[] }

interface Db { recorded: Recorded[]; rows: Record<string, unknown[]>; customer: unknown }
const db = vi.hoisted((): Db => ({ recorded: [], rows: {}, customer: null }));

vi.mock('@/lib/supabase.js', () => {
  function builder(table: string) {
    const rec = { table, calls: [] as { method: string; args: unknown[] }[] };
    db.recorded.push(rec);
    // Clé de données : la requête de solde se distingue par son `select`.
    const result = (): { data: unknown; error: null } => {
      if (table === 'customers') return { data: db.customer, error: null };
      const sel = rec.calls.find((c) => c.method === 'select')?.args[0] as string;
      const key = table === 'view_b2b_invoices' && sel === 'order_status, outstanding' ? 'balance'
        // Lectures du solde d'ouverture (lot D) : une clé chacune.
        : sel === 'invoice_total' ? 'openInvoices'
          : sel === 'amount' ? 'openPayments'
            : sel === 'delta' ? 'openAdjustments'
              // Annulations de règlement (revue 2026-12-16 I7).
              : sel === 'amount, voided_at' ? 'openVoids'
                : sel.startsWith('id, payment_number, voided_at') ? 'voids'
                  : table;
      return { data: db.rows[key] ?? [], error: null };
    };
    const b: Record<string, unknown> = {};
    for (const m of ['select', 'eq', 'neq', 'gte', 'lte', 'lt', 'gt', 'is', 'order', 'limit']) {
      b[m] = (...args: unknown[]) => { rec.calls.push({ method: m, args }); return b; };
    }
    b.maybeSingle = () => { rec.calls.push({ method: 'maybeSingle', args: [] }); return Promise.resolve(result()); };
    b.then = (ok: (v: unknown) => unknown, ko?: (e: unknown) => unknown) => Promise.resolve(result()).then(ok, ko);
    return b;
  }
  return { supabase: { from: (t: string) => builder(t) } };
});

const PERIOD = { from: '2026-11-01', to: '2026-11-30' };
const START = '2026-10-31T16:00:00.000Z';
const END = '2026-11-30T15:59:59.999Z';

function query(table: string, selectPrefix: string): Recorded {
  const r = db.recorded.find((q) => {
    const sel = q.calls.find((c) => c.method === 'select')?.args[0];
    return q.table === table && typeof sel === 'string' && sel.startsWith(selectPrefix);
  });
  if (r === undefined) throw new Error(`no query on ${table} (${selectPrefix})`);
  return r;
}

function has(q: Recorded, method: string, ...args: unknown[]): boolean {
  return q.calls.some((c) => c.method === method && JSON.stringify(c.args.slice(0, args.length)) === JSON.stringify(args));
}

function orderRow(i: number, outstanding = 100) {
  return {
    invoice_id: `o${String(i).padStart(5, '0')}`, order_number: `B2B-${i}`, invoice_number: null,
    invoice_date: '2026-11-05T02:00:00Z', b2b_delivered_at: null, order_status: 'completed',
    invoice_total: outstanding, amount_paid: 0, outstanding,
  };
}

function paymentRow(i: number, voidedAt: string | null = null) {
  return { id: `p${String(i).padStart(5, '0')}`, payment_number: `PAY-${i}`, paid_at: '2026-11-06T02:00:00Z', method: 'cash', reference: null, amount: 10, voided_at: voidedAt };
}

describe('fetchB2bStatement queries', () => {
  beforeEach(() => {
    db.recorded = [];
    db.rows = {};
    db.customer = { id: 'c1', name: 'Wayan', b2b_company_name: 'PT Kuta', b2b_tax_id: null, b2b_payment_terms_days: 30, phone: null, email: null };
  });

  it('reads only a B2B customer', async () => {
    await fetchB2bStatement('c1', PERIOD);
    const q = query('customers', 'id, name');
    expect(has(q, 'eq', 'id', 'c1')).toBe(true);
    expect(has(q, 'eq', 'customer_type', 'b2b')).toBe(true);
  });

  it('bounds orders by invoice_date over whole business days and excludes cancelled orders', async () => {
    await fetchB2bStatement('c1', PERIOD);
    const q = query('view_b2b_invoices', 'invoice_id');
    expect(has(q, 'eq', 'customer_id', 'c1')).toBe(true);
    expect(has(q, 'neq', 'order_status', 'voided')).toBe(true);
    expect(has(q, 'gte', 'invoice_date', START)).toBe(true);
    expect(has(q, 'lte', 'invoice_date', END)).toBe(true);
    expect(has(q, 'limit', B2B_STATEMENT_CAP + 1)).toBe(true);
  });

  it('bounds payments by paid_at, voided ones included for the running account', async () => {
    await fetchB2bStatement('c1', PERIOD);
    const q = query('b2b_payments', 'id, payment_number, paid_at');
    expect(has(q, 'eq', 'customer_id', 'c1')).toBe(true);
    // Revue 2026-12-16 I7 : le règlement annulé reste à sa date au compte courant.
    expect(has(q, 'is', 'voided_at', null)).toBe(false);
    expect(has(q, 'gte', 'paid_at', START)).toBe(true);
    expect(has(q, 'lte', 'paid_at', END)).toBe(true);
    expect(has(q, 'limit', B2B_STATEMENT_CAP + 1)).toBe(true);
  });

  it('computes the balance over unpaid, non-cancelled orders of any date, in a stable order', async () => {
    db.rows.balance = [{ order_status: 'completed', outstanding: 600 }, { order_status: 'b2b_pending', outstanding: 400 }];
    const s = await fetchB2bStatement('c1', PERIOD);
    const q = query('view_b2b_invoices', 'order_status, outstanding');
    expect(has(q, 'eq', 'customer_id', 'c1')).toBe(true);
    expect(has(q, 'neq', 'order_status', 'voided')).toBe(true);
    expect(has(q, 'gt', 'outstanding', 0)).toBe(true);
    expect(q.calls.some((c) => c.method === 'gte' || c.method === 'lte')).toBe(false);
    expect(has(q, 'order', 'invoice_date')).toBe(true);
    expect(has(q, 'order', 'invoice_id')).toBe(true);
    expect(s.balanceDue).toBe(1000);
    expect(s.capped).toEqual({ orders: false, payments: false, balance: false, adjustments: false, opening: false, voids: false });
  });

  it('slices each section at the cap and raises its own flag', async () => {
    db.rows.view_b2b_invoices = Array.from({ length: B2B_STATEMENT_CAP + 1 }, (_, i) => orderRow(i));
    db.rows.b2b_payments = Array.from({ length: B2B_STATEMENT_CAP + 1 }, (_, i) => paymentRow(i));
    db.rows.balance = Array.from({ length: B2B_STATEMENT_CAP + 1 }, () => ({ order_status: 'completed', outstanding: 5 }));
    const s = await fetchB2bStatement('c1', PERIOD);
    expect(s.orders).toHaveLength(B2B_STATEMENT_CAP);
    expect(s.payments).toHaveLength(B2B_STATEMENT_CAP);
    expect(s.capped).toEqual({ orders: true, payments: true, balance: true, adjustments: false, opening: false, voids: false });
    // Un solde tronqué n'est jamais rendu comme un chiffre.
    expect(s.balanceDue).toBeNull();
  });

  it('raises only the flag of the section that overflows', async () => {
    db.rows.b2b_payments = Array.from({ length: B2B_STATEMENT_CAP + 1 }, (_, i) => paymentRow(i));
    const s = await fetchB2bStatement('c1', PERIOD);
    expect(s.capped).toEqual({ orders: false, payments: true, balance: false, adjustments: false, opening: false, voids: false });
    expect(s.balanceDue).toBe(0);
  });

  it('reads the opening balance from everything strictly before the period', async () => {
    db.rows.openInvoices = [{ invoice_total: 1000 }, { invoice_total: 500 }];
    db.rows.openPayments = [{ amount: 700 }];
    db.rows.openAdjustments = [{ delta: -100 }, { delta: 50 }];
    const s = await fetchB2bStatement('c1', PERIOD);
    const inv = query('view_b2b_invoices', 'invoice_total');
    expect(has(inv, 'eq', 'customer_id', 'c1')).toBe(true);
    expect(has(inv, 'neq', 'order_status', 'voided')).toBe(true);
    expect(has(inv, 'lt', 'invoice_date', START)).toBe(true);
    const pay = db.recorded.find((r) => r.table === 'b2b_payments'
      && r.calls.some((c) => c.method === 'select' && c.args[0] === 'amount'))!;
    // Tous les règlements antérieurs ; les annulations antérieures se rajoutent à part.
    expect(has(pay, 'is', 'voided_at', null)).toBe(false);
    expect(has(pay, 'lt', 'paid_at', START)).toBe(true);
    const adj = query('b2b_balance_adjustments', 'delta');
    expect(has(adj, 'eq', 'customer_id', 'c1')).toBe(true);
    expect(has(adj, 'lt', 'created_at', START)).toBe(true);
    // 1 500 − 700 − 100 + 50
    expect(s.openingBalance).toBe(750);
    expect(s.closingBalance).toBe(750);
  });

  it('lists the period adjustments and carries them into the running balance', async () => {
    db.rows.openInvoices = [{ invoice_total: 200 }];
    db.rows.view_b2b_invoices = [orderRow(1, 100)];
    db.rows.b2b_payments = [paymentRow(1)];
    db.rows.b2b_balance_adjustments = [{ id: 'a1', created_at: '2026-11-07T02:00:00Z', delta: '-30', reason: 'Write-off' }];
    const s = await fetchB2bStatement('c1', PERIOD);
    const q = query('b2b_balance_adjustments', 'id, created_at');
    expect(has(q, 'gte', 'created_at', START)).toBe(true);
    expect(has(q, 'lte', 'created_at', END)).toBe(true);
    expect(s.adjustments).toEqual([{ id: 'a1', created_at: '2026-11-07T02:00:00Z', delta: -30, reason: 'Write-off' }]);
    // 200 + 100 (commande du 5) − 10 (règlement du 6) − 30 (ajustement du 7)
    expect(s.ledger.map((l) => l.balance)).toEqual([300, 290, 260]);
    expect(s.closingBalance).toBe(260);
  });

  it('never prints an opening or running balance built on a capped read', async () => {
    db.rows.openPayments = Array.from({ length: B2B_STATEMENT_CAP + 1 }, () => ({ amount: 1 }));
    db.rows.view_b2b_invoices = [orderRow(1, 100)];
    const s = await fetchB2bStatement('c1', PERIOD);
    expect(s.capped.opening).toBe(true);
    expect(s.openingBalance).toBeNull();
    expect(s.ledger.every((l) => l.balance === null)).toBe(true);
    expect(s.closingBalance).toBeNull();
  });

  it('drops a voided row even if the view returned one', async () => {
    db.rows.view_b2b_invoices = [orderRow(1), { ...orderRow(2), order_status: 'voided' }];
    const s = await fetchB2bStatement('c1', PERIOD);
    expect(s.orders.map((o) => o.invoice_id)).toEqual(['o00001']);
  });

  // Revue 2026-12-16 I7 : annulation d'un règlement à sa propre date.
  it('keeps a voided payment at its date and reverses it on the day it was voided', async () => {
    db.rows.openInvoices = [{ invoice_total: 200 }];
    db.rows.b2b_payments = [paymentRow(1, '2026-11-08T02:00:00Z'), paymentRow(2)];
    db.rows.voids = [{ id: 'p00001', payment_number: 'PAY-1', voided_at: '2026-11-08T02:00:00Z', amount: 10, void_reason: ' Wrong customer ' }];
    const s = await fetchB2bStatement('c1', PERIOD);
    const v = query('b2b_payments', 'id, payment_number, voided_at');
    expect(has(v, 'gte', 'voided_at', START)).toBe(true);
    expect(has(v, 'lte', 'voided_at', END)).toBe(true);
    expect(s.ledger.map((l) => [l.key, l.description, l.charge, l.credit, l.balance])).toEqual([
      ['p:p00001', 'Payment received (voided later)', 0, 10, 190],
      ['p:p00002', 'Payment received', 0, 10, 180],
      ['v:p00001', 'Payment voided: Wrong customer', 10, 0, 190],
    ]);
    // La section « Payments » et son total ne gardent que le règlement en vigueur.
    expect(s.payments.map((p) => p.id)).toEqual(['p00002']);
    expect(s.paymentsTotal).toBe(10);
    expect(s.closingBalance).toBe(190);
  });

  it('adds back to the opening balance a payment voided before the period', async () => {
    db.rows.openInvoices = [{ invoice_total: 500 }];
    db.rows.openPayments = [{ amount: 300 }, { amount: 100 }];
    db.rows.openVoids = [{ amount: 100, voided_at: '2026-10-20T02:00:00Z' }];
    const s = await fetchB2bStatement('c1', PERIOD);
    const ov = query('b2b_payments', 'amount, voided_at');
    expect(has(ov, 'eq', 'customer_id', 'c1')).toBe(true);
    expect(has(ov, 'lt', 'voided_at', START)).toBe(true);
    // 500 − 300 − 100 + 100
    expect(s.openingBalance).toBe(200);
  });

  it('never prints a running balance when the period voids overflow', async () => {
    db.rows.voids = Array.from({ length: B2B_STATEMENT_CAP + 1 }, (_, i) => ({
      id: `p${i}`, payment_number: `PAY-${i}`, voided_at: '2026-11-08T02:00:00Z', amount: 1, void_reason: null,
    }));
    const s = await fetchB2bStatement('c1', PERIOD);
    expect(s.capped.voids).toBe(true);
    expect(s.closingBalance).toBeNull();
  });
});
