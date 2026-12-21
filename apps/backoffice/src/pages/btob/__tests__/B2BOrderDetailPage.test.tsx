import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import B2BOrderDetailPage from '../B2BOrderDetailPage.js';
import { deferred, financialTestAuth, installFinancialBrowser, resetFinancialSession } from '@/lib/__tests__/financialAttemptTestUtils.js';
import { runFinancialAttempt } from '@/lib/pendingFinancialAttempts.js';

const { state, rpc, generatePdf, openPdf } = vi.hoisted(() => {
  // Délai client lu par la fiche ; `null` = aucun délai renseigné.
  const customer: { terms: number | null } = { terms: 30 };
  return {
    state: { delivered: false, paid: false, partial: false, missing: false, error: false, allowed: true,
      exportAllowed: true, missingInvoiceNumber: false, voided: false,
      terms: customer.terms, invoiceDate: '2026-09-10' },
    rpc: vi.fn(),
    generatePdf: vi.fn(),
    openPdf: vi.fn(),
  };
});
vi.mock('@/features/reports/hooks/useGeneratePdf.js', () => ({
  useGeneratePdf: () => ({ mutateAsync: generatePdf }),
}));
vi.mock('@/stores/authStore.js', async () => ({ useAuthStore: (await import('@/lib/__tests__/financialAttemptTestUtils.js')).financialTestAuth }));
vi.mock('@/features/btob/components/B2bOrderItemsPanel.js', () => ({
  B2bOrderItemsPanel: ({ orderId }: { orderId: string }) => <div>Items for {orderId}</div>,
}));
// L'historique a ses propres lectures et son test (b2b-order-activity.test.ts).
vi.mock('@/features/btob/components/B2bOrderActivity.js', () => ({
  B2bOrderActivity: ({ orderId }: { orderId: string }) => <div>Activity for {orderId}</div>,
}));
// Les règlements de la facture ont leur propre lecture et leur test.
vi.mock('@/features/btob/components/B2bOrderPaymentsCard.js', () => ({
  B2bOrderPaymentsCard: ({ orderId }: { orderId: string }) => <div>Payments for {orderId}</div>,
}));
vi.mock('@/features/btob/components/EditB2bOrderDialog.js', () => ({
  EditB2bOrderDialog: () => <div role="dialog">Edit B2B items</div>,
}));
vi.mock('@/features/btob/components/RecordB2bPaymentModal.js', () => ({
  RecordB2bPaymentModal: ({ initialInvoiceIds }: { initialInvoiceIds: string[] }) => (
    <div role="dialog">Payment for {initialInvoiceIds.join(',')}</div>
  ),
}));
vi.mock('@/lib/supabase.js', () => ({
  supabase: {
    rpc,
    from: (table: string) => {
      const chain = {
        select: () => chain,
        eq: () => chain,
        maybeSingle: () => Promise.resolve(table === 'customers'
          ? { data: { b2b_payment_terms_days: state.terms }, error: null }
          : table === 'orders'
            ? { data: state.voided ? {
                id: 'o1', order_number: 'BO-001', invoice_number: 'INV/001', customer_id: 'c1', total: 100,
                created_at: '2026-09-10T02:00:00Z', paid_at: null, status: 'voided', pickup_date: null,
                b2b_delivered_at: null, voided_at: '2026-09-11T02:00:00Z', void_reason: 'Duplicate order',
                customers: { name: 'Hotel', b2b_company_name: null },
              } : null, error: null }
            : {
          data: state.missing || state.voided
            ? null
            : {
                invoice_id: 'o1',
                order_number: 'BO-001',
                invoice_number: state.missingInvoiceNumber ? null : 'INV/001',
                customer_id: 'c1',
                customer_name: 'Hotel',
                invoice_date: state.invoiceDate,
                pickup_date: '2026-09-15',
                invoice_total: 100,
                amount_paid: state.paid ? 100 : state.partial ? 25 : 0,
                order_status: state.paid ? 'paid' : 'b2b_pending',
                paid_at: state.paid ? '2026-09-15' : null,
                outstanding: state.paid ? 0 : 100,
                b2b_delivered_at: state.delivered ? '2026-09-15' : null,
              },
          error: state.error ? { message: 'Connection failed' } : null,
        }),
      };
      return chain;
    },
  },
}));

function setup() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={['/backoffice/b2b/orders/o1?payment=unpaid']}>
        <Routes>
          <Route path="/backoffice/b2b/orders/:orderId" element={<B2BOrderDetailPage />} />
          <Route path="/backoffice/b2b/orders" element={<p>B2B orders list</p>} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

describe('B2B order detail', () => {
  beforeEach(() => {
    installFinancialBrowser(); resetFinancialSession();
    financialTestAuth.setState({ hasPermission: (permission) => state.allowed
      && (permission !== 'reports.export' || state.exportAllowed) });
    Object.assign(state, {
      delivered: false,
      paid: false,
      partial: false,
      missing: false,
      error: false,
      allowed: true,
      exportAllowed: true,
      missingInvoiceNumber: false,
      voided: false,
      terms: 30,
      invoiceDate: '2026-09-10',
    });
    rpc.mockReset();
    rpc.mockResolvedValue({ data: { order_number: 'BO-001', lines: [] }, error: null });
    generatePdf.mockReset();
    generatePdf.mockResolvedValue({ signed_url: 'https://example.test/invoice.pdf' });
    openPdf.mockReset();
    openPdf.mockReturnValue(null);
    vi.spyOn(window, 'open').mockImplementation(openPdf);
  });
  afterEach(() => { vi.restoreAllMocks(); });
  it.each([false, true])('opens the invoice PDF without changing payment when paid=%s', async (paid) => {
    state.paid = paid;
    setup();
    fireEvent.click(await screen.findByRole('button', { name: 'Print PDF' }));
    await waitFor(() => expect(openPdf).toHaveBeenCalledWith('https://example.test/invoice.pdf', '_blank', 'noopener'));
    expect(rpc.mock.calls).toEqual([['get_b2b_invoice_v4', { p_order_id: 'o1' }]]);
    expect(generatePdf).toHaveBeenCalledWith({ template: 'b2b_invoice',
      data: { order_number: 'BO-001', lines: [] }, filename: 'invoice-INV-001' });
  });
  it('uses the order number when no invoice number is assigned', async () => {
    state.missingInvoiceNumber = true;
    setup();
    fireEvent.click(await screen.findByRole('button', { name: 'Print PDF' }));
    await waitFor(() => expect(generatePdf).toHaveBeenCalledWith(expect.objectContaining({ filename: 'invoice-BO-001' })));
  });
  it('disables PDF export independently from payment permissions', async () => {
    state.exportAllowed = false;
    setup();
    const print = await screen.findByRole('button', { name: 'Print PDF' });
    expect(print).toBeDisabled();
    expect(print).toHaveAttribute('title', 'You do not have permission to export B2B invoices.');
    expect(screen.getByRole('button', { name: 'Record payment' })).toBeEnabled();
    fireEvent.click(print);
    expect(rpc).not.toHaveBeenCalled();
  });
  it('prevents another export while preparing the PDF', async () => {
    const pending = deferred<{ signed_url: string }>();
    generatePdf.mockReturnValueOnce(pending.promise);
    setup();
    fireEvent.click(await screen.findByRole('button', { name: 'Print PDF' }));
    const preparing = await screen.findByRole('button', { name: 'Preparing PDF…' });
    expect(preparing).toBeDisabled();
    expect(preparing).toHaveAttribute('aria-busy', 'true');
    fireEvent.click(preparing);
    expect(generatePdf).toHaveBeenCalledTimes(1);
    await act(async () => {
      pending.resolve({ signed_url: 'https://example.test/invoice.pdf' });
      await pending.promise;
    });
    await waitFor(() => expect(screen.getByRole('button', { name: 'Print PDF' })).toBeEnabled());
  });
  it('shows export errors and allows a new attempt', async () => {
    generatePdf.mockRejectedValueOnce(new Error('PDF unavailable'));
    setup();
    fireEvent.click(await screen.findByRole('button', { name: 'Print PDF' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Could not generate the invoice PDF. Please try again.');
    expect(openPdf).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Print PDF' }));
    await waitFor(() => expect(openPdf).toHaveBeenCalledTimes(1));
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });
  it('opens directly with items, actions and a return link preserving filters', async () => {
    setup();
    expect(await screen.findByRole('heading', { level: 1, name: 'B2B order BO-001' })).toBeInTheDocument();
    expect(screen.getByText('Items for o1')).toBeInTheDocument();
    const crumbs = screen.getByRole('navigation', { name: 'Breadcrumb' });
    expect(crumbs).toHaveTextContent('Sales');
    expect(crumbs).toHaveTextContent('#BO-001');
    expect(within(crumbs).getByRole('link', { name: 'B2B orders' })).toHaveAttribute(
      'href',
      '/backoffice/b2b/orders?payment=unpaid',
    );
    fireEvent.click(screen.getByRole('button', { name: 'Record payment' }));
    expect(screen.getByRole('dialog')).toHaveTextContent('Payment for o1');
  });
  it('refreshes delivery status after confirming pickup without marking the order paid', async () => {
    rpc.mockImplementation(() => {
      state.delivered = true;
      return Promise.resolve({ data: { order_id: 'o1', pickup_date: '2026-09-15', b2b_delivered_at: '2026-09-15T10:00:00Z' }, error: null });
    });
    setup();
    fireEvent.click(await screen.findByRole('button', { name: 'Mark as collected' }));
    fireEvent.click(screen.getAllByRole('button', { name: 'Mark as collected' }).at(-1)!);
    await waitFor(() => {
      expect(screen.getByText('Collected')).toBeInTheDocument();
    });
    expect(screen.getByText('Unpaid')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Mark as collected' })).not.toBeInTheDocument();
  });
  it('disables writes for a reader without permissions', async () => {
    state.allowed = false;
    setup();
    expect(await screen.findByRole('button', { name: 'Mark as collected' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Record payment' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Edit order' })).toBeDisabled();
  });
  it('opens editing for an unpaid and uncollected order', async () => {
    setup();
    fireEvent.click(await screen.findByRole('button', { name: 'Edit order' }));
    expect(screen.getByRole('dialog')).toHaveTextContent('Edit B2B items');
  });
  it.each(['paid', 'partial', 'delivered'] as const)('does not offer editing after %s', async (flag) => {
    state[flag] = true;
    setup();
    await screen.findByRole('heading', { level: 1, name: 'B2B order BO-001' });
    expect(screen.queryByRole('button', { name: 'Edit order' })).not.toBeInTheDocument();
  });
  it('cancels an unpaid order with a reason, then returns to the list', async () => {
    rpc.mockResolvedValue({ data: { order_id: 'o1' }, error: null });
    setup();
    fireEvent.click(await screen.findByRole('button', { name: 'Cancel order' }));
    const dialog = screen.getByRole('dialog');
    expect(within(dialog).getByRole('button', { name: 'Cancel invoice' })).toBeDisabled();
    fireEvent.change(within(dialog).getByTestId('cb2b-reason'), { target: { value: 'Wrong quantity' } });
    fireEvent.change(within(dialog).getByTestId('cb2b-pin'), { target: { value: '112233' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Cancel invoice' }));
    expect(await screen.findByText('B2B orders list')).toBeInTheDocument();
    expect(rpc).toHaveBeenCalledWith('cancel_b2b_order_v7', expect.objectContaining({
      p_order_id: 'o1', p_reason: 'Wrong quantity', p_manager_pin: '112233' }));
  });
  it('keeps the order open and shows the server refusal', async () => {
    rpc.mockResolvedValue({ data: null, error: { message: 'order_has_payments' } });
    setup();
    fireEvent.click(await screen.findByRole('button', { name: 'Cancel order' }));
    fireEvent.change(screen.getByTestId('cb2b-reason'), { target: { value: 'Wrong quantity' } });
    fireEvent.change(screen.getByTestId('cb2b-pin'), { target: { value: '112233' } });
    fireEvent.click(screen.getByRole('button', { name: 'Cancel invoice' }));
    expect(await screen.findByTestId('cb2b-error')).toHaveTextContent('already has a payment allocated');
    expect(screen.queryByText('B2B orders list')).not.toBeInTheDocument();
  });
  it('explains that a balance write-down blocks the cancel', async () => {
    rpc.mockResolvedValue({ data: null, error: { message: 'order_has_adjustments' } });
    setup();
    fireEvent.click(await screen.findByRole('button', { name: 'Cancel order' }));
    fireEvent.change(screen.getByTestId('cb2b-reason'), { target: { value: 'Wrong quantity' } });
    fireEvent.change(screen.getByTestId('cb2b-pin'), { target: { value: '112233' } });
    fireEvent.click(screen.getByRole('button', { name: 'Cancel invoice' }));
    expect(await screen.findByTestId('cb2b-error')).toHaveTextContent('A balance write-down already covers part of this invoice');
  });
  it.each(['paid', 'partial'] as const)('does not offer cancelling after %s', async (flag) => {
    state[flag] = true;
    setup();
    await screen.findByRole('heading', { level: 1, name: 'B2B order BO-001' });
    expect(screen.queryByRole('button', { name: 'Cancel order' })).not.toBeInTheDocument();
  });
  it('disables cancelling without the cancel permission', async () => {
    financialTestAuth.setState({ hasPermission: (permission) => permission !== 'b2b.order.cancel' });
    setup();
    const cancel = await screen.findByRole('button', { name: 'Cancel order' });
    expect(cancel).toBeDisabled();
    expect(cancel).toHaveAttribute('title', 'You do not have permission to cancel B2B orders.');
  });
  it('shows a missing order without offering actions', async () => {
    state.missing = true;
    setup();
    expect(await screen.findByText('Order not found or no longer available.')).toBeInTheDocument();
    // Titre et retour vers la liste restent rendus quand la fiche est introuvable.
    expect(screen.getByRole('heading', { level: 1, name: 'B2B order' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'B2B orders' })).toHaveAttribute('href', '/backoffice/b2b/orders?payment=unpaid');
    expect(screen.queryByRole('button', { name: 'Record payment' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Print PDF' })).not.toBeInTheDocument();
  });
  it('shows a retry on a read error', async () => {
    state.error = true;
    setup();
    expect(await screen.findByRole('alert')).toHaveTextContent('Connection failed');
    expect(screen.getByRole('button', { name: 'Try again' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { level: 1, name: 'B2B order' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'B2B orders' })).toBeInTheDocument();
  });
  it('shows the money in the right rail in mono tabular figures', async () => {
    state.partial = true;
    setup();
    await screen.findByRole('heading', { level: 1, name: 'B2B order BO-001' });
    const money = screen.getByTestId('b2b-order-money');
    expect(within(money).getByText('Total')).toBeInTheDocument();
    expect(within(money).getByText('Paid')).toBeInTheDocument();
    expect(within(money).getByText('Remaining to pay')).toBeInTheDocument();
    for (const dd of money.querySelectorAll('dd')) expect(dd.className).toContain('font-data');
  });
  it('keeps Check pending payment available after the invoice becomes fully settled', async () => {
    state.paid = true;
    await runFinancialAttempt({ scope: { environment: import.meta.env.VITE_SUPABASE_URL as string,
      profileId: 'profile-a', operation: 'payment', target: 'c1' }, expectedRevision: null,
      payload: { customerId: 'c1', amount: 100, method: 'store_credit', invoiceIds: ['o1'] },
      current: () => true, send: () => Promise.reject(new Error('Lost response')) }).catch(() => undefined);
    setup(); fireEvent.click(await screen.findByRole('button', { name: 'Check pending payment' }));
    expect(screen.getByRole('dialog')).toHaveTextContent('Payment for o1');
  });
  // ── Lot D (2026-12-16) ────────────────────────────────────────────────────
  it('shows the invoice number, the due date from the customer terms and the payments section', async () => {
    setup();
    await screen.findByRole('heading', { level: 1, name: 'B2B order BO-001' });
    expect(screen.getByText('INV/001')).toBeInTheDocument();
    // 2026-09-10 + 30 j ; la date est passée et rien n'est réglé : en retard.
    expect(screen.getByTestId('b2b-order-due')).toHaveTextContent('10/10/2026');
    expect(screen.getByTestId('b2b-order-due')).toHaveTextContent('overdue');
    expect(screen.getByText('Payments for o1')).toBeInTheDocument();
  });
  it('shows no due date when the customer has no payment terms', async () => {
    state.terms = null;
    state.invoiceDate = new Date().toISOString();
    setup();
    await screen.findByRole('heading', { level: 1, name: 'B2B order BO-001' });
    expect(screen.getByTestId('b2b-order-due')).toHaveTextContent('—');
    expect(screen.getByTestId('b2b-order-due')).not.toHaveTextContent('overdue');
    expect(screen.getByText('No payment terms set')).toBeInTheDocument();
  });
  it('hides Cancel on a collected order for a non-owner', async () => {
    state.delivered = true;
    setup();
    await screen.findByRole('heading', { level: 1, name: 'B2B order BO-001' });
    expect(screen.queryByRole('button', { name: 'Cancel order' })).not.toBeInTheDocument();
  });
  it('keeps Cancel on a collected order for the owner (SUPER_ADMIN)', async () => {
    state.delivered = true;
    financialTestAuth.setState({ user: { id: 'profile-a', full_name: 'Owner', role_code: 'SUPER_ADMIN', employee_code: 'A' } });
    setup();
    expect(await screen.findByRole('button', { name: 'Cancel order' })).toBeEnabled();
  });
  it('opens a cancelled order read-only, with its void reason', async () => {
    state.voided = true;
    setup();
    await screen.findByRole('heading', { level: 1, name: 'B2B order BO-001' });
    expect(screen.getByText('Voided')).toBeInTheDocument();
    expect(screen.getByText('Duplicate order')).toBeInTheDocument();
    for (const name of ['Record payment', 'Cancel order', 'Mark as collected', 'Edit order']) {
      expect(screen.queryByRole('button', { name })).not.toBeInTheDocument();
    }
    expect(screen.queryByText('Payments for o1')).not.toBeInTheDocument();
  });
});
