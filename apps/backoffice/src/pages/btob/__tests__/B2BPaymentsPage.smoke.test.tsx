// apps/backoffice/src/pages/btob/__tests__/B2BPaymentsPage.smoke.test.tsx
//
// Lot 1 B2B (fix/b2b-dead-classes-and-states) — premier smoke dédié de la
// page Payments : rendu nominal, tirets pendant le chargement (jamais des
// zéros, ADR-025), alertes visibles sur échec des lectures.
// 2026-12-16 (lot A) : colonne « Bank match », vue « Not matched », détail
// d'une ligne, bouton d'annulation gardé par b2b.payment.void, vue « Voided ».

import { describe, it, expect, vi, beforeEach } from 'vitest';
import { fireEvent, render, screen, within } from '@testing-library/react';
import { MemoryRouter, useLocation } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import B2BPaymentsPage from '../B2BPaymentsPage.js';
import type * as ReconciliationModule from '@/features/btob/hooks/useB2bPaymentReconciliation.js';

type Mode = 'ok' | 'loading' | 'error';
const mockState = vi.hoisted((): { mode: Mode } => ({ mode: 'ok' }));

const DASH_DATA = {
  activeClients: 2,
  monthlyRevenue: 850_000,
  monthlyDeltaPct: 10,
  outstandingAr: 250_000,
  pendingOrders: 1,
  totalOrders: 3,
  topClients: [
    {
      id: 'b1', name: 'Hotel Kuta', b2b_company_name: 'PT Kuta',
      b2b_current_balance: 250_000, b2b_credit_limit: 1_000_000,
      total_spent: 5_000_000, total_visits: 12, last_visit_at: '2026-04-10T00:00:00Z',
    },
  ],
  recentOrders: [],
  aging: [
    { label: 'Current', range: '0-30 days', total: 250_000, count: 1 },
  ],
};

// Débiteurs : « Mama Pizza » n'est PAS dans topClients. L'onglet Outstanding
// doit le lister quand même (défaut constaté en production le 2026-11-21).
const debtorsState = vi.hoisted((): { total: number | null; paymentsCapped: boolean } => ({ total: null, paymentsCapped: false }));
const DEBTOR_ROWS = [
  { id: 'b9', name: 'Mama Pizza', b2b_company_name: null, b2b_current_balance: 6_860_000, b2b_credit_limit: null },
  { id: 'b1', name: 'Hotel Kuta', b2b_company_name: 'PT Kuta', b2b_current_balance: 250_000, b2b_credit_limit: 1_000_000 },
];

const PAYMENTS_DATA = [
  {
    id: 'p1', payment_number: 'PAY-0001', customer_id: 'b1',
    customer_name: 'Hotel Kuta', company_name: 'PT Kuta',
    amount: 150_000, method: 'transfer', reference: 'TRX-9',
    paid_at: '2026-08-01T08:00:00Z', notes: null,
    proof_path: null, voided_at: null, void_reason: null,
  },
  {
    id: 'p2', payment_number: 'PAY-0002', customer_id: 'b1',
    customer_name: 'Hotel Kuta', company_name: 'PT Kuta',
    amount: 90_000, method: 'qris', reference: 'QR-1',
    paid_at: '2026-08-02T08:00:00Z', notes: null,
    proof_path: null, voided_at: null, void_reason: null,
  },
  {
    id: 'p3', payment_number: 'PAY-0003', customer_id: 'b1',
    customer_name: 'Hotel Kuta', company_name: 'PT Kuta',
    amount: 40_000, method: 'cash', reference: null,
    paid_at: '2026-08-03T08:00:00Z', notes: null,
    proof_path: null, voided_at: null, void_reason: null,
  },
];

const VOIDED_DATA = [
  {
    id: 'p9', payment_number: 'PAY-0009', customer_id: 'b1',
    customer_name: 'Hotel Kuta', company_name: 'PT Kuta',
    amount: 70_000, method: 'transfer', reference: 'TRX-OLD',
    paid_at: '2026-07-01T08:00:00Z', notes: null,
    proof_path: null, voided_at: '2026-07-05T08:00:00Z', void_reason: 'Duplicate bank transfer entry',
  },
];

const perms = vi.hoisted((): { denied: Set<string> } => ({ denied: new Set() }));

function queryResult(data: unknown) {
  if (mockState.mode === 'loading') {
    return { data: undefined, isLoading: true, error: null, refetch: vi.fn() };
  }
  if (mockState.mode === 'error') {
    return { data: undefined, isLoading: false, error: new Error('query failed'), refetch: vi.fn() };
  }
  return { data, isLoading: false, error: null, refetch: vi.fn() };
}

vi.mock('@/features/btob/hooks/useB2bDashboard.js', () => ({
  useB2bDashboard: () => queryResult(DASH_DATA),
}));
vi.mock('@/features/btob/hooks/useB2bDebtors.js', () => ({
  useB2bDebtors: () => queryResult({ rows: DEBTOR_ROWS, total: debtorsState.total ?? DEBTOR_ROWS.length }),
}));
vi.mock('@/features/btob/hooks/useB2bPaymentsReceived.js', () => ({
  B2B_PAYMENTS_RECEIVED_CAP: 500,
  useB2bPaymentsReceived: (_period: string, status = 'active') =>
    queryResult({ rows: status === 'voided' ? VOIDED_DATA : PAYMENTS_DATA, capped: debtorsState.paymentsCapped }),
}));
// p1 rapproché, p2 non rapproché, p3 en espèces (n/a).
vi.mock('@/features/btob/hooks/useB2bPaymentReconciliation.js', async (importOriginal) => {
  const actual = await importOriginal<typeof ReconciliationModule>();
  const row = (id: string, method: string, reconciled: boolean) => [id, {
    payment_id: id, reconciled, in_transit: false, voided: false, method,
    bank_transaction_date: reconciled ? '2026-08-02' : null, bank_reference: null,
  }] as const;
  return {
    ...actual,
    useB2bPaymentReconciliation: () => ({
      data: new Map([row('p1', 'transfer', true), row('p2', 'qris', false), row('p3', 'cash', false)]),
      isLoading: false, error: null, refetch: vi.fn(),
    }),
  };
});
vi.mock('@/features/btob/hooks/useB2bPaymentDetail.js', () => ({
  B2B_PAYMENT_DETAIL_QUERY_KEY: ['b2b-payment-detail'],
  openB2bPaymentProof: vi.fn(),
  useB2bPaymentDetail: (id: string) => ({
    isLoading: false, error: null, refetch: vi.fn(),
    data: {
      id, payment_number: 'PAY-0001', reference: 'TRX-9', notes: null, proof_path: null,
      created_at: '2026-08-01T08:05:00Z', voided_at: null, void_reason: null,
      creator: { full_name: 'Ayu Cashier' }, voider: null,
      allocations: [{ id: 'a1', amount_applied: 150_000, invoice: { invoice_number: 'INV-2026-0042', order_number: 'B2B-0042' } }],
    },
  }),
}));
vi.mock('@/features/btob/hooks/useVoidB2bPayment.js', () => ({
  useVoidB2bPayment: () => ({ mutateAsync: vi.fn(), isPending: false }),
  VoidB2bPaymentError: class extends Error {},
}));
// Sous-arbres à hooks propres — hors du périmètre de ce smoke.
vi.mock('@/features/btob/components/B2bInvoicesTab.js', () => ({
  B2bInvoicesTab: () => <div data-testid="invoices-tab-stub" />,
}));
vi.mock('@/features/btob/components/RecordB2bPaymentModal.js', () => ({
  RecordB2bPaymentModal: () => null,
}));

vi.mock('@/stores/authStore.js', () => ({
  useAuthStore: (sel: (s: { hasPermission: (p: string) => boolean }) => unknown) =>
    sel({ hasPermission: (p: string) => !perms.denied.has(p) }),
}));

function LocationProbe() {
  const loc = useLocation();
  return <output data-testid="location">{loc.search}</output>;
}

function renderPage(initialEntry = '/backoffice/b2b/payments') {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={qc}>
      <MemoryRouter initialEntries={[initialEntry]}>
        <B2BPaymentsPage />
        <LocationProbe />
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

describe('B2BPaymentsPage', () => {
  beforeEach(() => { mockState.mode = 'ok'; debtorsState.total = null; debtorsState.paymentsCapped = false; perms.denied = new Set(); });

  it('shows the bank match of each received payment, n/a for cash', async () => {
    renderPage('/backoffice/b2b/payments?tab=received');
    expect(await screen.findByTestId('b2b-payment-match-p1')).toHaveTextContent('Matched');
    expect(screen.getByTestId('b2b-payment-match-p2')).toHaveTextContent('Not matched');
    expect(screen.getByTestId('b2b-payment-match-p3')).toHaveTextContent('n/a');
  });

  it('filters the received payments to those not matched yet', async () => {
    renderPage('/backoffice/b2b/payments?tab=received&view=unmatched');
    expect(await screen.findByLabelText(/payment status/i)).toHaveValue('unmatched');
    expect(screen.getByText('PAY-0002')).toBeInTheDocument();
    expect(screen.queryByText('PAY-0001')).not.toBeInTheDocument();
    expect(screen.queryByText('PAY-0003')).not.toBeInTheDocument();
  });

  it('opens a payment row on its details, with the void action for an authorised user', async () => {
    renderPage('/backoffice/b2b/payments?tab=received');
    const row = await screen.findByTestId('b2b-payment-row-p1');
    fireEvent.click(within(row).getByRole('button', { expanded: false }));
    const detail = await screen.findByTestId('b2b-payment-detail-p1');
    expect(detail).toHaveTextContent('INV-2026-0042');
    expect(detail).toHaveTextContent('Ayu Cashier');
    expect(detail).toHaveTextContent('TRX-9');
    expect(within(detail).getByRole('button', { name: 'Void payment' })).toBeInTheDocument();
  });

  it('hides the void action without b2b.payment.void', async () => {
    perms.denied = new Set(['b2b.payment.void']);
    renderPage('/backoffice/b2b/payments?tab=received');
    const row = await screen.findByTestId('b2b-payment-row-p1');
    fireEvent.click(within(row).getByRole('button', { expanded: false }));
    const detail = await screen.findByTestId('b2b-payment-detail-p1');
    expect(within(detail).queryByRole('button', { name: 'Void payment' })).not.toBeInTheDocument();
  });

  it('lists voided payments apart with their badge, outside the received totals', async () => {
    renderPage('/backoffice/b2b/payments?tab=received&view=voided');
    expect(await screen.findByText('PAY-0009')).toBeInTheDocument();
    expect(screen.getByTestId('b2b-payment-row-p9')).toHaveTextContent('Voided');
    expect(screen.queryByText('PAY-0001')).not.toBeInTheDocument();
    // Le compteur reste celui des règlements actifs.
    expect(screen.getByTestId('kpi-b2b-payments-count')).toHaveTextContent('3');
  });

  // Le total reçu est une somme côté client sur 500 lignes au plus.
  it('says when Total received only covers the latest 500 payments', async () => {
    debtorsState.paymentsCapped = true;
    renderPage();
    expect(await screen.findByText(/latest 500 payments only/i)).toBeInTheDocument();
    expect(screen.getByTestId('kpi-b2b-payments-count')).toHaveTextContent('3+');
  });

  it('says nothing about a cap when every payment was read', async () => {
    renderPage();
    await screen.findByText(/total received/i);
    expect(screen.queryByText(/latest 500 payments only/i)).not.toBeInTheDocument();
  });

  it('lists every debtor, not only the dashboard top clients', async () => {
    renderPage();
    expect(await screen.findByText('Mama Pizza')).toBeInTheDocument();
    expect(screen.getByText('PT Kuta')).toBeInTheDocument();
    expect(screen.getByRole('tab', { name: /outstanding/i })).toHaveTextContent('Outstanding (2)');
    expect(screen.queryByText(/largest balances of/i)).not.toBeInTheDocument();
  });

  it('says so when the debtor list is capped', async () => {
    debtorsState.total = 3;
    renderPage();
    expect(await screen.findByText(/showing the 2 largest balances of 3 clients in debt/i)).toBeInTheDocument();
  });

  it('renders the archetype header and the four tabs, Outstanding first', async () => {
    renderPage();
    expect(await screen.findByRole('heading', { name: /b2b payments/i })).toBeInTheDocument();
    expect(screen.getByLabelText('Breadcrumb')).toHaveTextContent('Sales');
    expect(screen.getByLabelText('Breadcrumb')).toHaveTextContent('B2B payments');
    expect(screen.getAllByRole('button', { name: 'Record payment' })[0]).toHaveClass('bg-ink');
    const tabs = screen.getAllByRole('tab');
    expect(tabs.map((t) => t.textContent)).toEqual([
      expect.stringMatching(/outstanding/i),
      expect.stringMatching(/aging report/i),
      expect.stringMatching(/received/i),
      expect.stringMatching(/invoices/i),
    ]);
    // L'onglet par défaut est le recouvrement (fiche B2B.md §9).
    expect(screen.getByRole('tab', { name: /outstanding/i })).toHaveAttribute('aria-selected', 'true');
    expect(screen.getByText('PT Kuta')).toBeInTheDocument();
  });

  it('?tab=invoices still lands on the Invoices tab (JE drill-down deep-link)', async () => {
    renderPage('/backoffice/b2b/payments?tab=invoices');
    expect(await screen.findByRole('tab', { name: /invoices/i })).toHaveAttribute('aria-selected', 'true');
    expect(screen.getByTestId('invoices-tab-stub')).toBeInTheDocument();
  });

  it('scopes the filters to the tabs they act on', async () => {
    renderPage('/backoffice/b2b/payments?tab=received');
    // Received : recherche + méthode + période.
    expect(await screen.findByLabelText(/payment method/i)).toBeInTheDocument();
    expect(screen.getByLabelText(/period/i)).toBeInTheDocument();
    expect(screen.getByText('PAY-0001')).toBeInTheDocument();
  });

  it('keeps tab, search, method and period in the URL', async () => {
    renderPage('/backoffice/b2b/payments?tab=received&q=PAY&method=cash&period=30d');
    expect(await screen.findByRole('tab', { name: /received/i })).toHaveAttribute('aria-selected', 'true');
    expect(screen.getByLabelText(/search payments/i)).toHaveValue('PAY');
    expect(screen.getByLabelText(/payment method/i)).toHaveValue('cash');
    expect(screen.getByLabelText(/period/i)).toHaveValue('30d');
    fireEvent.change(screen.getByLabelText(/payment method/i), { target: { value: 'transfer' } });
    expect(screen.getByTestId('location').textContent).toContain('method=transfer');
    expect(screen.getByTestId('location').textContent).toContain('tab=received');
  });

  it('ignores unknown tab, method and period values', async () => {
    renderPage('/backoffice/b2b/payments?tab=nope&method=bitcoin&period=forever');
    expect(await screen.findByRole('tab', { name: /outstanding/i })).toHaveAttribute('aria-selected', 'true');
    fireEvent.mouseDown(screen.getByRole('tab', { name: /received/i }));
    fireEvent.click(screen.getByRole('tab', { name: /received/i }));
    expect(await screen.findByLabelText(/payment method/i)).toHaveValue('all');
    expect(screen.getByLabelText(/period/i)).toHaveValue('all');
  });

  it('renders no filter row on the Aging tab', async () => {
    renderPage('/backoffice/b2b/payments?tab=aging');
    expect(await screen.findByRole('tab', { name: /aging report/i })).toHaveAttribute('aria-selected', 'true');
    expect(screen.queryByLabelText(/search payments/i)).not.toBeInTheDocument();
    expect(screen.queryByLabelText(/payment method/i)).not.toBeInTheDocument();
  });

  it('renders dashes, never zeros, in the KPI row while loading', async () => {
    mockState.mode = 'loading';
    renderPage();
    await screen.findByText(/total received/i);
    expect(screen.getAllByText('—').length).toBeGreaterThanOrEqual(4);
    expect(screen.queryByText('Rp 0')).not.toBeInTheDocument();
  });

  it('renders visible alerts when the reads fail', async () => {
    mockState.mode = 'error';
    renderPage();
    expect(await screen.findByText(/receivables could not be loaded/i)).toBeInTheDocument();
    expect(screen.getByText(/outstanding balances could not be loaded/i)).toBeInTheDocument();
    expect(screen.getAllByText('—').length).toBeGreaterThanOrEqual(4);
  });
});
