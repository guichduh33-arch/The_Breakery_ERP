// apps/backoffice/src/pages/btob/__tests__/B2BStatementPage.smoke.test.tsx
//
// Relevé de compte B2B — la page : état vide sans client, lignes et totaux du
// document, bouton d'impression, période lue dans l'URL et changement de client
// écrit dans l'URL.

import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { act } from 'react';
import { fireEvent, render, screen, within } from '@testing-library/react';
import { MemoryRouter, useLocation } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import B2BStatementPage from '../B2BStatementPage.js';
import type * as StatementHook from '@/features/btob/hooks/useB2bStatement.js';
import { buildStatementLedger } from '@/features/btob/b2bStatementLedger.js';

vi.mock('@/lib/supabase.js', () => ({ supabase: {} }));

const state = vi.hoisted(() => ({
  capped: false,
  error: false,
  staleError: false,
  balanceCapped: false,
  calls: [] as { customerId: string | null; from: string; to: string }[],
}));

const STATEMENT = {
  customer: {
    id: 'c1', name: 'Wayan', b2b_company_name: 'PT Kuta Hotel', b2b_tax_id: '01.234.567.8-901.000',
    b2b_payment_terms_days: 30, phone: '+62 811 000', email: 'ap@kuta.test',
  },
  orders: [
    {
      invoice_id: 'o1', order_number: 'B2B-0001', invoice_number: 'INV-0001',
      invoice_date: '2026-11-03T02:00:00Z', b2b_delivered_at: '2026-11-04T03:00:00Z',
      order_status: 'completed', invoice_total: 1_000_000, amount_paid: 400_000, outstanding: 600_000,
    },
    {
      invoice_id: 'o2', order_number: 'B2B-0002', invoice_number: null,
      invoice_date: '2026-11-10T02:00:00Z', b2b_delivered_at: null,
      order_status: 'b2b_pending', invoice_total: 250_000, amount_paid: 0, outstanding: 250_000,
    },
  ],
  payments: [
    { id: 'p1', payment_number: 'PAY-0001', paid_at: '2026-11-05T02:00:00Z', method: 'transfer', reference: 'TRX-9', amount: 400_000 },
  ],
  // Une baisse de créance passée en perte : ligne du compte courant (lot D).
  adjustments: [
    { id: 'a1', created_at: '2026-11-20T02:00:00Z', delta: -50_000, reason: 'Rounding write-off' },
  ],
  openingBalance: 300_000,
  closingBalance: 1_100_000,
  orderTotals: { total: 1_250_000, paid: 400_000, outstanding: 850_000 },
  paymentsTotal: 400_000,
  balanceDue: 1_100_000,
  capped: { orders: false, payments: false, balance: false, adjustments: false, opening: false, voids: false },
};
const LEDGER = buildStatementLedger(300_000, STATEMENT.orders, STATEMENT.payments, STATEMENT.adjustments);

vi.mock('@/features/btob/hooks/useB2bCustomers.js', () => ({
  useB2bCustomers: () => ({
    data: [
      { id: 'c1', name: 'Wayan', b2b_company_name: 'PT Kuta Hotel', b2b_credit_limit: null, b2b_current_balance: 0 },
      { id: 'c2', name: 'Mama Pizza', b2b_company_name: null, b2b_credit_limit: null, b2b_current_balance: 0 },
    ],
    isLoading: false, error: null, refetch: vi.fn(),
  }),
}));

vi.mock('@/features/btob/hooks/useB2bStatement.js', async (importOriginal) => {
  const actual = await importOriginal<typeof StatementHook>();
  return {
    ...actual,
    useB2bStatement: (customerId: string | null, period: { from: string; to: string }) => {
      state.calls.push({ customerId, ...period });
      if (customerId === null) return { data: undefined, isLoading: false, error: null, refetch: vi.fn() };
      if (state.error) return { data: undefined, isLoading: false, error: new Error('boom'), refetch: vi.fn() };
      const data = {
        ...STATEMENT,
        ledger: LEDGER,
        balanceDue: state.balanceCapped ? null : STATEMENT.balanceDue,
        capped: { ...STATEMENT.capped, orders: state.capped, balance: state.balanceCapped },
      };
      // Refetch en échec : React Query garde l'ancien `data` ET pose `error`.
      if (state.staleError) return { data, isLoading: false, error: new Error('refetch failed'), refetch: vi.fn() };
      return { data, isLoading: false, error: null, refetch: vi.fn() };
    },
  };
});

function LocationProbe() {
  const loc = useLocation();
  return <output data-testid="location">{loc.search}</output>;
}

function renderPage(initialEntry = '/backoffice/b2b/statement') {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={qc}>
      <MemoryRouter initialEntries={[initialEntry]}>
        <B2BStatementPage />
        <LocationProbe />
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

describe('B2BStatementPage', () => {
  beforeEach(() => {
    state.capped = false; state.error = false; state.staleError = false; state.balanceCapped = false; state.calls = [];
  });
  afterEach(() => { vi.useRealTimers(); });

  it('shows an empty state and a disabled Print button until a customer is chosen', () => {
    renderPage();
    expect(screen.getByText('Choose a customer')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /print/i })).toBeDisabled();
    expect(screen.queryByTestId('b2b-statement-document')).not.toBeInTheDocument();
  });

  it('defaults the period to the current business month', () => {
    renderPage();
    const from = screen.getByLabelText<HTMLInputElement>('From').value;
    const to = screen.getByLabelText<HTMLInputElement>('To').value;
    expect(from).toMatch(/^\d{4}-\d{2}-01$/);
    expect(from.slice(0, 7)).toBe(to.slice(0, 7));
  });

  it('renders orders, payments, totals and the balance due for the customer in the URL', () => {
    renderPage('/backoffice/b2b/statement?customer=c1&from=2026-11-01&to=2026-11-30');
    expect(state.calls.at(-1)).toEqual({ customerId: 'c1', from: '2026-11-01', to: '2026-11-30' });

    const doc = screen.getByTestId('b2b-statement-document');
    expect(within(doc).getByText('STATEMENT OF ACCOUNT')).toBeInTheDocument();
    expect(within(doc).getByText('PT Kuta Hotel')).toBeInTheDocument();
    expect(within(doc).getByText('01.234.567.8-901.000')).toBeInTheDocument();
    expect(within(doc).getByText('30 days')).toBeInTheDocument();
    expect(within(doc).getAllByText(/November 1, 2026/).length).toBeGreaterThan(0);

    expect(within(doc).getByText('B2B-0001')).toBeInTheDocument();
    expect(within(doc).getAllByText('INV-0001').length).toBeGreaterThan(0);
    expect(within(doc).getByText('Not collected')).toBeInTheDocument();
    expect(within(doc).getAllByText('PAY-0001').length).toBeGreaterThan(0);
    expect(within(doc).getByText('Bank transfer')).toBeInTheDocument();

    expect(screen.getByTestId('statement-orders-total')).toHaveTextContent(/1[.,]250[.,]000/);
    expect(screen.getByTestId('statement-orders-outstanding')).toHaveTextContent(/850[.,]000/);
    expect(screen.getByTestId('statement-payments-total')).toHaveTextContent(/400[.,]000/);
    expect(screen.getByTestId('statement-summary-balance')).toHaveTextContent(/1[.,]100[.,]000/);
    expect(within(doc).getByText(/balance due as of/i)).toBeInTheDocument();
    expect(within(doc).queryByRole('note')).not.toBeInTheDocument();
  });

  it('opens on the opening balance and shows the running balance after each movement, adjustments included', () => {
    renderPage('/backoffice/b2b/statement?customer=c1&from=2026-11-01&to=2026-11-30');
    const ledger = screen.getByTestId('statement-ledger');
    expect(screen.getByTestId('statement-opening-balance')).toHaveTextContent(/300[.,]000/);
    expect(within(ledger).getByText(/Opening balance on November 1, 2026/)).toBeInTheDocument();
    const rows = within(ledger).getAllByRole('row').filter((r) => r.getAttribute('data-testid')?.startsWith('statement-ledger-'));
    expect(rows.map((r) => r.getAttribute('data-testid'))).toEqual([
      'statement-ledger-o:o1', 'statement-ledger-p:p1', 'statement-ledger-o:o2', 'statement-ledger-a:a1',
    ]);
    // Solde courant : 300 000 + 1 000 000 − 400 000 + 250 000 − 50 000.
    expect(rows[0]).toHaveTextContent(/1[.,]300[.,]000/);
    expect(rows[1]).toHaveTextContent(/900[.,]000/);
    expect(rows[2]).toHaveTextContent(/1[.,]150[.,]000/);
    expect(rows[3]).toHaveTextContent(/Balance adjustment: Rounding write-off/);
    expect(rows[3]).toHaveTextContent(/1[.,]100[.,]000/);
    expect(screen.getByTestId('statement-closing-balance')).toHaveTextContent(/1[.,]100[.,]000/);
    expect(screen.getByTestId('statement-summary-opening')).toHaveTextContent(/300[.,]000/);
  });

  it('prints with window.print()', () => {
    const print = vi.spyOn(window, 'print').mockImplementation(() => undefined);
    renderPage('/backoffice/b2b/statement?customer=c1');
    const btn = screen.getByRole('button', { name: /print/i });
    expect(btn).toBeEnabled();
    fireEvent.click(btn);
    expect(print).toHaveBeenCalledTimes(1);
    print.mockRestore();
  });

  it('says so when a section is capped', () => {
    state.capped = true;
    renderPage('/backoffice/b2b/statement?customer=c1');
    expect(screen.getByRole('note')).toHaveTextContent(/totals for this section are incomplete/i);
  });

  it('shows an error banner instead of figures when the statement fails to load', () => {
    state.error = true;
    renderPage('/backoffice/b2b/statement?customer=c1');
    expect(screen.getByTestId('b2b-statement-error')).toBeInTheDocument();
    expect(screen.queryByTestId('b2b-statement-document')).not.toBeInTheDocument();
  });

  it('hides stale figures and disables Print when a refetch fails over cached data', () => {
    state.staleError = true;
    renderPage('/backoffice/b2b/statement?customer=c1');
    expect(screen.getByTestId('b2b-statement-error')).toBeInTheDocument();
    expect(screen.queryByTestId('b2b-statement-document')).not.toBeInTheDocument();
    expect(screen.queryByText('B2B-0001')).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: /print/i })).toBeDisabled();
  });

  it('never prints a capped balance as a final figure', () => {
    state.balanceCapped = true;
    renderPage('/backoffice/b2b/statement?customer=c1');
    const balance = screen.getByTestId('statement-summary-balance');
    expect(balance).toHaveTextContent(/unavailable/i);
    expect(balance).not.toHaveTextContent(/1[.,]100[.,]000/);
    expect(screen.getByRole('note')).toHaveTextContent(/balance due cannot be computed/i);
  });

  it('stamps the sheet with the time of printing (beforeprint and Print click)', () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-11-10T04:00:00Z'));
    const print = vi.spyOn(window, 'print').mockImplementation(() => undefined);
    renderPage('/backoffice/b2b/statement?customer=c1&from=2026-11-01&to=2026-11-30');
    const doc = screen.getByTestId('b2b-statement-document');
    expect(within(doc).getByText(/balance due as of november 10, 2026/i)).toBeInTheDocument();

    vi.setSystemTime(new Date('2026-11-12T04:00:00Z'));
    act(() => { window.dispatchEvent(new Event('beforeprint')); });
    expect(within(doc).getByText(/balance due as of november 12, 2026/i)).toBeInTheDocument();

    vi.setSystemTime(new Date('2026-11-14T04:00:00Z'));
    fireEvent.click(screen.getByRole('button', { name: /print/i }));
    expect(within(doc).getByText(/balance due as of november 14, 2026/i)).toBeInTheDocument();
    expect(print).toHaveBeenCalledTimes(1);
    print.mockRestore();
  });

  it('writes the chosen customer and dates to the URL', () => {
    renderPage();
    fireEvent.change(screen.getByLabelText('Customer'), { target: { value: 'c2' } });
    expect(screen.getByTestId('location')).toHaveTextContent('customer=c2');
    fireEvent.change(screen.getByLabelText('From'), { target: { value: '2026-10-01' } });
    expect(screen.getByTestId('location')).toHaveTextContent('from=2026-10-01');
  });
});
