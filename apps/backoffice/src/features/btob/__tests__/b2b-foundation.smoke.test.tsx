// apps/backoffice/src/features/btob/__tests__/b2b-foundation.smoke.test.tsx
//
// Session 24 / Phase 2.A.5 — smoke for the B2B foundation surfaces.
//   T1 — useB2bDashboard.aging is built from view_ar_aging (not last_visit_at).
//   T2 — "+ New B2B Order" is enabled, click opens CreateB2bOrderModal.
//   T3 — RecordB2bPaymentModal submit calls the record_b2b_payment_v8 mutation.

import { describe, it, expect, vi, beforeEach } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import B2BDashboardPage from '@/pages/btob/B2BDashboardPage.js';
import { RecordB2bPaymentModal } from '@/features/btob/components/RecordB2bPaymentModal.js';
// Le MÊME formateur que la page : l'assertion épingle le montant, pas une
// chaîne recopiée à la main qui divergerait au premier changement de locale.
import { formatIdr } from '@/features/dashboard/utils/format.js';
import { financialTestAuth, installFinancialBrowser, resetFinancialSession } from '@/lib/__tests__/financialAttemptTestUtils.js';

const mockRpc = vi.fn();

// `total_spent` is deliberately stale/zero on b2: no write path maintains it,
// so any KPI derived from it under-reports. T4 pins that down.
const CLIENTS = [
  { id: 'b1', name: 'Hotel Kuta',  b2b_company_name: 'PT Kuta',
    b2b_current_balance: 250000, b2b_credit_limit: 1000000,
    total_spent: 5000000, total_visits: 12, last_visit_at: '2026-04-10T00:00:00Z' },
  { id: 'b2', name: 'Villa Sanur', b2b_company_name: 'PT Sanur',
    b2b_current_balance: 0, b2b_credit_limit: null,
    total_spent: 0, total_visits: 0, last_visit_at: null },
];

// Three invoices over two distinct clients — one of them unpaid.
const B2B_INVOICES = [
  { invoice_id: 'i1', order_number: 'B2B-0001', customer_id: 'b1',
    invoice_total: 300000, invoice_date: '2026-04-02T00:00:00Z',
    paid_at: '2026-04-03T00:00:00Z', order_status: 'paid' },
  { invoice_id: 'i2', order_number: 'B2B-0002', customer_id: 'b1',
    invoice_total: 120000, invoice_date: '2026-04-05T00:00:00Z',
    paid_at: null, order_status: 'b2b_pending' },
  { invoice_id: 'i3', order_number: 'B2B-0003', customer_id: 'b2',
    invoice_total: 90000,  invoice_date: '2026-04-06T00:00:00Z',
    paid_at: '2026-04-07T00:00:00Z', order_status: 'paid' },
];
const AGING = [
  { customer_id: 'b1', bucket: '31-60', invoice_count: 2, total_outstanding: 750000, max_age_days: 45 },
  { customer_id: 'b1', bucket: '90+',   invoice_count: 1, total_outstanding: 120000, max_age_days: 95 },
];
const PRODUCTS = [
  { id: 'p1', sku: 'BREAD-01', name: 'Sourdough Loaf', price: 25000, current_stock: 40, unit: 'pcs' },
];

// ADR-026 — les agrégats viennent de get_b2b_dashboard_counters ; le payload
// reflète EXACTEMENT les fixtures ci-dessus (3 factures, 2 clients, 1 impayée,
// aging 750k + 120k).
const B2B_COUNTERS = {
  active_clients: 2,
  monthly_revenue: 0,
  prev_monthly_revenue: 0,
  outstanding_ar: 870000,
  pending_orders: 1,
  total_orders: 3,
  top_clients: [
    { id: 'b1', name: 'Hotel Kuta', b2b_company_name: 'PT Kuta',
      b2b_current_balance: 250000, b2b_credit_limit: 1000000,
      total_spent: 420000, total_visits: 2, last_visit_at: '2026-04-05T00:00:00Z' },
    { id: 'b2', name: 'Villa Sanur', b2b_company_name: 'PT Sanur',
      b2b_current_balance: 0, b2b_credit_limit: null,
      total_spent: 90000, total_visits: 1, last_visit_at: '2026-04-06T00:00:00Z' },
  ],
  aging: { '31-60': { count: 2, total: 750000 }, '90+': { count: 1, total: 120000 } },
};

interface RpcResult { data: unknown; error: { message: string } | null }

vi.mock('@/lib/supabase.js', () => {
  type Row = Record<string, unknown>;
  function tableRows(table: string): Row[] {
    if (table === 'view_ar_aging')      return AGING;
    if (table === 'view_b2b_invoices')  return B2B_INVOICES;
    if (table === 'products')           return PRODUCTS;
    if (table === 'orders')             return [];
    if (table === 'b2b_payments')       return [];
    return CLIENTS;
  }
  function buildChain(table: string) {
    let rows: Row[] = tableRows(table);
    let headOnly = false;
    type Resolver = (v: RpcResult & { count: number }) => unknown;
    const chain: Record<string, unknown> = {
      select: (_cols?: unknown, opts?: { count?: string; head?: boolean }) => {
        if (opts?.head === true) headOnly = true;
        return chain;
      },
      // Only applied when the fixture actually carries the column, so that
      // filters on columns the fixtures omit (deleted_at…) stay no-ops.
      is: (col: string, val: unknown) => {
        rows = rows.filter((r) => !(col in r) || r[col] === val);
        return chain;
      },
      eq:     () => chain,
      in:     () => chain,
      gte:    () => chain,
      order:  () => chain,
      limit:  (n: number) => { rows = rows.slice(0, n); return chain; },
      maybeSingle: () => {
        const args = mockRpc.mock.calls.at(-1)?.[1] as Record<string, unknown>;
        return Promise.resolve({ data: { id: 'pay-1', payment_number: 'BP-2026-0001',
          customer_id: args.p_customer_id, idempotency_key: args.p_idempotency_key,
          amount: args.p_amount, method: args.p_method, journal_entry_id: 'je-1' }, error: null });
      },
      then:   (resolve: Resolver) =>
        resolve({ data: headOnly ? null : rows, error: null, count: rows.length }),
    };
    return chain;
  }
  return {
    supabase: {
      from: (table: string) => buildChain(table),
      rpc:  (fn: string, args: unknown) => {
        if (fn === 'get_b2b_dashboard_counters_v1') {
          return Promise.resolve({ data: B2B_COUNTERS, error: null });
        }
        const out = mockRpc(fn, args) as RpcResult | undefined;
        return Promise.resolve(out ?? {
          data: {
            payment_id: 'pay-1', payment_number: 'BP-2026-0001',
            allocation: [{ invoice_id: 'i2', amount_applied: 100000, fully_settled: false }],
            allocations: [{ invoice_id: 'i2', amount_applied: 100000, fully_settled: false }], je_id: 'je-1',
            allocated_total: 100000, unallocated: 0,
            customer_balance_after: 150000, idempotent_replay: false,
          },
          error: null,
        });
      },
    },
  };
});

vi.mock('@/stores/authStore.js', async () => ({ useAuthStore: (await import('@/lib/__tests__/financialAttemptTestUtils.js')).financialTestAuth }));

if (typeof crypto.randomUUID !== 'function') {
  Object.defineProperty(globalThis.crypto, 'randomUUID', {
    value: () => '00000000-0000-0000-0000-000000000001',
  });
}

function newClient(): QueryClient {
  return new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
}

function renderDashboard(): void {
  render(
    <QueryClientProvider client={newClient()}>
      <MemoryRouter>
        <B2BDashboardPage />
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

/**
 * Text of a KpiTile's VALUE, addressed by its own `data-testid`.
 *
 * This used to read `getByText(label).parentElement?.textContent` and strip the
 * label back out. That worked only while the label and the value were the tile's
 * *only* two children. The design campaign moved `B2BDashboardPage` from the
 * `packages/ui` tile — where the note slot was a *sibling of the label block* —
 * to the back-office `KpiTile`, where label, value and `children` are three
 * direct siblings. From that commit on, the note concatenated into the same
 * `textContent`: T4 read `'3All time'` and failed on a value that was correct.
 *
 * The tile now stamps `${testId}-value` on the value span, so the assertion is
 * pinned to the value and cannot pick up a note again.
 *
 * CORRECTION (2026-08-18) — une note précédente affirmait ici que T1 « dépend
 * des lignes live de `view_ar_aging` sur la base dev ». C'EST FAUX, et cette
 * erreur a coûté une enquête : tout ce fichier est monté sur `vi.mock` de
 * `@/lib/supabase.js`, et `view_ar_aging` y rend la fixture AGING. Aucun test
 * d'ici ne touche la base. Les deux échecs étaient de la MÊME nature — des
 * régressions de rendu de la campagne design — et le second se lisait dans son
 * message : « expected 0 to be greater than or equal to 1 » comptait des nœuds
 * du DOM, pas des lignes d'une vue.
 */
function kpiValue(testId: string): string {
  return screen.getByTestId(`${testId}-value`).textContent?.trim() ?? '';
}

function renderPaymentModal(): void {
  render(
    <QueryClientProvider client={newClient()}>
      <MemoryRouter>
        <RecordB2bPaymentModal open={true} onClose={() => undefined} />
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

describe('B2B foundation (S24)', () => {
  beforeEach(() => {
    mockRpc.mockReset(); installFinancialBrowser(); resetFinancialSession();
    financialTestAuth.setState({ hasPermission: (p) =>
      p === 'customers.read' || p === 'b2b.order.create' || p === 'customers.update'
      || p === 'b2b.payment.record' || p === 'b2b.order.cancel' });
  });

  it('T1 — dashboard outstanding AR aggregates view_ar_aging rows', async () => {
    renderDashboard();
    // 750 000 + 120 000 = 870 000, les deux seaux de la fixture AGING.
    //
    // L'assertion porte sur l'INFOBULLE, pas sur le texte visible. La campagne
    // design du 2026-08-18 a fait passer cette tuile au format court parce
    // qu'un montant IDR à sept chiffres cassait en deux lignes : elle affiche
    // « Rp 870 rb » et garde l'exact dans `title`, via la prop `valueTitle`.
    // L'ancienne assertion balayait le DOM à la recherche de « 870.000 » — elle
    // testait donc un CHOIX DE FORMATAGE, et le changer la cassait sans qu'une
    // seule règle métier ait bougé. Le montant exact, lui, est ce que la vue
    // agrège : c'est lui qu'il faut épingler.
    await waitFor(() => {
      const value = screen.getByTestId('kpi-b2b-outstanding-ar-value');
      expect(value).toHaveAttribute('title', formatIdr(870000));
    }, { timeout: 4000 });
  });

  // Regression — the order KPIs used to be derived from a 50-row slice of
  // `customers` ordered by the never-maintained `total_spent`: "Total orders"
  // only saw the orders of the clients that survived the slice, and
  // "Active clients" counted clients with total_spent > 0 (here: 1 of 2).
  // Both now read view_b2b_invoices, so they must reflect all three invoices
  // across both clients.
  it('T4 — order KPIs count every B2B invoice, not a total_spent slice', async () => {
    renderDashboard();
    await waitFor(() => {
      expect(kpiValue('kpi-b2b-total-orders')).toBe('3');
    }, { timeout: 4000 });
    expect(kpiValue('kpi-b2b-active-clients')).toBe('2');
    expect(kpiValue('kpi-b2b-pending-orders')).toBe('1');
  });

  it('T2 — + New B2B Order button is enabled (RPC wired)', async () => {
    renderDashboard();
    const btn = await screen.findByRole('button', { name: /new b2b order/i });
    expect(btn).toBeEnabled();
  });

  it('T2b (lot 4) — le modal dit « Pickup date », jamais « Delivery » (pickup-only)', async () => {
    renderDashboard();
    const btn = await screen.findByRole('button', { name: /new b2b order/i });
    fireEvent.click(btn);
    expect(await screen.findByLabelText(/pickup date/i)).toBeInTheDocument();
    expect(screen.queryByText(/delivery date/i)).not.toBeInTheDocument();
  });

  it('T3 — RecordB2bPaymentModal submit calls record_b2b_payment_v8', async () => {
    renderPaymentModal();
    // Wait for B2B customer option to appear.
    await waitFor(() => {
      expect(screen.queryByRole('option', { name: 'PT Kuta' })).not.toBeNull();
    });

    fireEvent.change(screen.getByLabelText(/^customer$/i),   { target: { value: 'b1' } });
    fireEvent.change(screen.getByLabelText(/^amount$/i),     { target: { value: '100000' } });
    // Date d'hier : une date de plus de 30 jours exigerait la case de rétrodatage.
    const d = new Date(); d.setDate(d.getDate() - 1);
    const pad = (n: number) => String(n).padStart(2, '0');
    const paidAt = `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T10:30`;
    fireEvent.change(screen.getByLabelText(/^paid at/i),     { target: { value: paidAt } });
    // Aucun moyen de paiement n'est présélectionné.
    fireEvent.change(screen.getByLabelText(/^method$/i),     { target: { value: 'cash' } });

    const submit = screen.getByRole('button', { name: /record payment/i });
    await waitFor(() => expect(submit).toBeEnabled());
    fireEvent.click(submit);

    await waitFor(() => {
      expect(mockRpc).toHaveBeenCalledWith('record_b2b_payment_v8', expect.objectContaining({
        p_customer_id: 'b1',
        p_amount:      100000,
        p_paid_at:     paidAt,
      }));
    });
  });
});
