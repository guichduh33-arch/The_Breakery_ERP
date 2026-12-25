// apps/backoffice/src/pages/orders/__tests__/OrdersListPage.smoke.test.tsx
// Session 32 / Wave 3.C — OrdersListPage smoke test (3 cases).
// Session 33 / Wave 4 corrective — bumped RPC name v1→v2 + added mocks for
// useOrdersRealtime (channel) + useLanDevices + useAuthStore so the page
// can mount cleanly in JSDOM without a live supabase client.
// Session 37 / C2 (BO-03) — T4: toast.error fires when loadItemsAndOpenEdit fails.
//
// T1 : default mount calls get_orders_list_v8 with empty filters.
// T2 : URL params propagate into p_filters JSONB.
// T3 : clicking the row date link navigates to /backoffice/orders/:id.
// T4 (C2/BO-03) : toast.error fired when order_items fetch fails.
// T10-T12 (S3-21) : colonnes Created/Paid/Table, filtre table dans l'URL et
// dans les DEUX appels (liste v8 + compteurs v6).

import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor, within } from '@testing-library/react';
import { MemoryRouter, Routes, Route, useLocation } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import OrdersListPage from '../OrdersListPage.js';

// ── sonner mock ────────────────────────────────────────────────────────────
const toastErrorSpy = vi.fn();
const toastSuccessSpy = vi.fn();
vi.mock('sonner', () => ({ toast: {
  error: (...a: unknown[]): void => { toastErrorSpy(...a); },
  success: (...a: unknown[]): void => { toastSuccessSpy(...a); },
  info: vi.fn(),
} }));

// ── export CSV : on capte les lignes écrites, sans téléchargement JSDOM ─────
const exportSpy = vi.fn();
vi.mock('@/features/orders/exportOrdersCsv.js', () => ({
  exportOrdersCsv: (...a: unknown[]): void => { exportSpy(...a); },
}));

// ── supabase mock ──────────────────────────────────────────────────────────
const rpcMock = vi.fn();
const fromMock = vi.fn();
const channelMock = {
  on: vi.fn().mockReturnThis(),
  subscribe: vi.fn((cb?: (s: string) => void) => { cb?.('SUBSCRIBED'); return channelMock; }),
};

vi.mock('@/lib/supabase.js', () => ({
  supabase: {
    rpc:           (...args: unknown[]): unknown => rpcMock(...args) as unknown,
    channel:       vi.fn(() => channelMock),
    removeChannel: vi.fn(),
    from:          (...args: unknown[]): unknown => fromMock(...args) as unknown,
  },
}));

// useAuthStore : grant all permissions so row actions render
vi.mock('@/stores/authStore.js', () => ({
  useAuthStore: (selector: (s: { hasPermission: (c: string) => boolean }) => unknown) =>
    selector({ hasPermission: (_c: string) => true }),
}));

// ── default from() chain returning empty data ──────────────────────────────
function makeFromChain(overrides: Partial<{ error: unknown; data: unknown[] }> = {}) {
  const chain = {
    select: vi.fn().mockReturnThis(),
    eq:     vi.fn().mockReturnThis(),
    is:     vi.fn().mockReturnThis(),
    then:   (
      resolve: (r: { data: unknown[]; error: unknown }) => void,
    ) =>
      Promise.resolve({
        data: overrides.data ?? [],
        error: overrides.error ?? null,
      }).then(resolve),
  };
  return chain;
}

function LocationProbe() {
  const loc = useLocation();
  return <output data-testid="location">{loc.search}</output>;
}

function renderRoute(initialEntry: string) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={qc}>
      <MemoryRouter initialEntries={[initialEntry]}>
        <Routes>
          <Route path="/backoffice/orders" element={<><OrdersListPage /><LocationProbe /></>} />
          <Route path="/backoffice/orders/:id" element={<div>OrderDetailStub</div>} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

const SAMPLE_ROW = {
  id: 'o-1',
  order_number: 'ORD-001',
  order_type: 'dine_in',
  status: 'draft',
  total: 100_000,
  created_at: '2026-05-15T10:00:00Z',
  paid_at: null,
  table_number: null,
  customer_id: null,
  customer_name: null,
  customer_type: null,
  served_by: null,
  served_by_name: 'Alice',
  terminal_id: null,
  refund_status: 'none',
  has_modifiers: false,
  payment_method_primary: 'cash',
  items_count: 3,
};

const SAMPLE_COUNTERS = {
  total:    { count: 1, amount: 100_000 },
  paid:     { count: 0, amount: 0 },
  unpaid:   { count: 1, amount: 100_000 },
  refunded: { count: 0, amount: 0 },
  by_status: { draft: { count: 1, amount: 100_000 } },
};

describe('OrdersListPage smoke', () => {
  beforeEach(() => {
    rpcMock.mockReset();
    fromMock.mockReset();
    toastErrorSpy.mockReset();
    // default: rpc returns 1 row; from() returns empty data (no order_items loaded)
    rpcMock.mockResolvedValue({
      data: { lines: [SAMPLE_ROW], next_cursor_val: null },
      error: null,
    });
    fromMock.mockReturnValue(makeFromChain());
  });

  it('offers unpaid cancellation in the row actions menu', async () => {
    renderRoute('/backoffice/orders');
    fireEvent.click(await screen.findByTestId('row-actions-o-1'));
    fireEvent.click(screen.getByTestId('row-void-unpaid-o-1'));
    expect(await screen.findByRole('alertdialog')).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Void unpaid order' })).toBeInTheDocument();
  });

  it('T1 default mount calls RPC v4 with default range and empty filters', async () => {
    renderRoute('/backoffice/orders');
    await screen.findByText(/ORD-001/);
    expect(rpcMock).toHaveBeenCalledWith('get_orders_list_v8', expect.objectContaining({
      p_filters: {},
    }));
  });

  it('T2 URL params propagate to RPC v4 filters', async () => {
    renderRoute('/backoffice/orders?payment_method=cash&customer_id=c-1&start=2026-05-01&end=2026-05-26');
    await screen.findByText(/ORD-001/);
    expect(rpcMock).toHaveBeenCalledWith('get_orders_list_v8', expect.objectContaining({
      p_start: '2026-05-01',
      p_end: '2026-05-26',
      p_filters: { payment_method: 'cash', customer_id: 'c-1' },
    }));
  });

  it('T3 clicking Details opens the order drawer', async () => {
    renderRoute('/backoffice/orders');
    // Les actions de ligne vivent dans le menu `…` depuis la convergence du
    // 2026-08-31 : on ouvre, puis on clique l'entrée nommée.
    fireEvent.click(await screen.findByTestId('row-actions-o-1'));
    fireEvent.click(screen.getByTestId('row-details-o-1'));
    await waitFor(() => expect(screen.getByTestId('order-detail-drawer')).toBeInTheDocument());
  });

  it('T4 (C2/BO-03) toast.error fires when order_items fetch fails', async () => {
    // Make the from('order_items') chain return an error
    fromMock.mockReturnValue(makeFromChain({ error: { message: 'db_error_42501' } }));

    renderRoute('/backoffice/orders');
    // Wait for the list row to appear
    fireEvent.click(await screen.findByTestId('row-actions-o-1'));
    // Click Edit items to trigger loadItemsAndOpenEdit
    fireEvent.click(screen.getByTestId('row-edit-o-1'));
    // toast.error should fire with the error message
    await waitFor(() => expect(toastErrorSpy).toHaveBeenCalledWith(
      expect.stringContaining('db_error_42501'),
    ));
  });

  // ── ADR-025 : preuves UI de la refonte List ──────────────────────────────
  it('T5 (ADR-025 D2) counters RPC is called WITHOUT the active status filter', async () => {
    renderRoute('/backoffice/orders?status=completed&payment_method=cash');
    await screen.findByText(/ORD-001/);
    // Les lignes reçoivent le statut…
    const listFiltersMatcher: unknown = expect.objectContaining({ status: 'completed', payment_method: 'cash' });
    expect(rpcMock).toHaveBeenCalledWith('get_orders_list_v8', expect.objectContaining({
      p_filters: listFiltersMatcher,
    }));
    // …les compteurs jamais : ils mesurent la fenêtre, pas le panier actif.
    const countersCalls = rpcMock.mock.calls.filter((c) => c[0] === 'get_orders_counters_v6');
    expect(countersCalls.length).toBeGreaterThan(0);
    for (const call of countersCalls) {
      const args = call[1] as unknown as { p_filters: Record<string, unknown> };
      expect(args.p_filters).not.toHaveProperty('status');
      expect(args.p_filters).toMatchObject({ payment_method: 'cash' });
    }
  });

  it('T6 (ADR-025 D3) the strip names real statuses — the fantasy labels are dead', async () => {
    renderRoute('/backoffice/orders');
    await screen.findByText(/ORD-001/);
    const strip = screen.getByTestId('orders-counters');
    expect(strip).toHaveTextContent('Pending payment');
    expect(strip).toHaveTextContent('B2B pending');
    expect(strip).toHaveTextContent('Voided');
    // « New / Preparing / Ready » projetaient des étapes cuisine sur des
    // statuts qui ne les portent pas (ADR-009) — morts avec la refonte.
    expect(screen.queryByText('Preparing')).toBeNull();
    expect(screen.queryByText('Ready')).toBeNull();
  });

  // Review PR #367 (finding 5) : un échec des compteurs ne doit JAMAIS rendre
  // des zéros présentés comme des faits.
  it('T7 counters failure renders dashes and an alert, never zeros', async () => {
    rpcMock.mockImplementation((name: unknown) =>
      Promise.resolve(
        name === 'get_orders_counters_v6'
          ? { data: null, error: { message: 'counters down' } }
          : { data: { lines: [SAMPLE_ROW], next_cursor_val: null, next_cursor_id: null }, error: null },
      ),
    );
    renderRoute('/backoffice/orders');
    await screen.findByText(/ORD-001/);
    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent(/order counts could not be loaded/i);
    const strip = screen.getByTestId('orders-counters');
    expect(strip).toHaveTextContent('—');
    // La bande ne montre aucun « 0 » inventé pour le total.
    expect(strip).not.toHaveTextContent(/All orders0/);
  });

  // Production 2026-11-21 : l'agrégat met ~16 s sur la fenêtre par défaut.
  // Pendant ce temps la bande rendait « 0 » partout et le pied « 50 of 0 ».
  it('T7b counters still loading render dashes and count the loaded rows', async () => {
    rpcMock.mockImplementation((name: unknown) =>
      name === 'get_orders_counters_v6'
        ? new Promise(() => { /* jamais résolu : chargement en cours */ })
        : Promise.resolve({ data: { lines: [SAMPLE_ROW], next_cursor_val: null, next_cursor_id: null }, error: null }),
    );
    renderRoute('/backoffice/orders');
    await screen.findByText(/ORD-001/);
    const strip = screen.getByTestId('orders-counters');
    expect(strip).toHaveTextContent('—');
    expect(strip).not.toHaveTextContent(/All orders0/);
    expect(screen.getByText('1 loaded')).toBeInTheDocument();
    expect(screen.queryByText(/1 of 0/)).not.toBeInTheDocument();
  });

  // Review PR #367 (finding 1) : une commande réglée PAR STATUT sans ligne
  // order_payments (règlement B2B) lit « Paid », pas « Unpaid ».
  it('T8 settled-by-status row shows Paid in the payment cell', async () => {
    const b2bRow = { ...SAMPLE_ROW, id: 'o-2', order_number: 'B2B-001', status: 'paid', payment_method_primary: null };
    rpcMock.mockImplementation((name: unknown) =>
      Promise.resolve(
        name === 'get_orders_counters_v6'
          ? { data: SAMPLE_COUNTERS, error: null }
          : { data: { lines: [b2bRow], next_cursor_val: null, next_cursor_id: null }, error: null },
      ),
    );
    renderRoute('/backoffice/orders');
    const row = await screen.findByText(/B2B-001/);
    expect(row).toBeInTheDocument();
    const table = screen.getByTestId('orders-table');
    expect(table).toHaveTextContent('Paid');
    expect(table).not.toHaveTextContent('Unpaid');
  });

  // Critique design 2026-08-26 : `mixed` est une valeur SYNTHÉTIQUE de la RPC,
  // hors enum `payment_method` — sans libellé, elle sortait en minuscule à côté
  // de « Cash » et « QRIS ».
  it('T9 the synthetic mixed payment value renders as a label, not as a raw enum', async () => {
    const mixedRow = { ...SAMPLE_ROW, id: 'o-3', order_number: 'ORD-MIX', payment_method_primary: 'mixed' };
    rpcMock.mockImplementation((name: unknown) =>
      Promise.resolve(
        name === 'get_orders_counters_v6'
          ? { data: SAMPLE_COUNTERS, error: null }
          : { data: { lines: [mixedRow], next_cursor_val: null, next_cursor_id: null }, error: null },
      ),
    );
    renderRoute('/backoffice/orders');
    await screen.findByText(/ORD-MIX/);
    const table = screen.getByTestId('orders-table');
    expect(table).toHaveTextContent('Mixed');
    expect(within(table).queryByText('mixed')).toBeNull();
  });

  // ── S3-21 : heure de création, heure de paiement, table ──────────────────
  it('T10 shows Created, Paid and Table columns, with a dash when paid or table is missing', async () => {
    const paidRow = {
      ...SAMPLE_ROW, id: 'o-4', order_number: 'ORD-PAID', status: 'paid',
      created_at: '2026-05-15T02:00:00Z', paid_at: '2026-05-15T03:30:00Z', table_number: 'T-07',
    };
    rpcMock.mockImplementation((name: unknown) =>
      Promise.resolve(
        name === 'get_orders_counters_v6'
          ? { data: SAMPLE_COUNTERS, error: null }
          : { data: { lines: [paidRow, SAMPLE_ROW], next_cursor_val: null, next_cursor_id: null }, error: null },
      ),
    );
    renderRoute('/backoffice/orders');
    await screen.findByText(/ORD-PAID/);
    const table = screen.getByTestId('orders-table');
    for (const h of ['Created', 'Paid', 'Table']) {
      expect(within(table).getByRole('columnheader', { name: new RegExp(`^${h}`) })).toBeInTheDocument();
    }
    expect(within(table).queryByRole('columnheader', { name: /^Time/ })).toBeNull();
    const rows = within(table).getAllByRole('row');
    const paid = rows.find((r) => r.textContent?.includes('ORD-PAID'));
    const open = rows.find((r) => r.textContent?.includes('ORD-001'));
    // WITA = UTC+8 : 02:00Z → 10:00, 03:30Z → 11:30.
    expect(paid).toHaveTextContent('10:00');
    expect(paid).toHaveTextContent('11:30');
    expect(paid).toHaveTextContent('T-07');
    // Ni paiement ni table : deux tirets, en plus du client absent.
    const dashes = within(open!).getAllByText('—');
    expect(dashes.length).toBeGreaterThanOrEqual(3);
  });

  it('uses attribution-aware list and counters for the staff report drill-down', async () => {
    rpcMock.mockImplementation((name: string) => Promise.resolve({
      data: name === 'get_orders_counters_v7' ? SAMPLE_COUNTERS : {
        lines: [{ ...SAMPLE_ROW, waiter_id: 'u-2', waiter_name: 'Server Bob', served_by_name: 'Cashier Alice' }], next_cursor_val: null,
      }, error: null,
    }));
    renderRoute('/backoffice/orders?sales_staff_id=u-2&sales_attribution=waiter&start=2026-05-01&end=2026-05-01');
    expect(await screen.findByText('Server Bob')).toBeInTheDocument();
    expect(screen.getByText('Cashier Alice')).toBeInTheDocument();
    expect(screen.getByTestId('orders-sales-attribution')).toHaveTextContent('recognized sales');
    const filters = { sales_staff_id: 'u-2', sales_attribution: 'waiter' };
    expect(rpcMock).toHaveBeenCalledWith('get_orders_list_v9', expect.objectContaining({ p_filters: filters }));
    expect(rpcMock).toHaveBeenCalledWith('get_orders_counters_v7', expect.objectContaining({ p_filters: filters }));
  });

  it('T11 ?table_number reaches p_filters of BOTH the list and the counters', async () => {
    renderRoute('/backoffice/orders?table_number=T-07');
    await screen.findByText(/ORD-001/);
    expect(rpcMock).toHaveBeenCalledWith('get_orders_list_v8', expect.objectContaining({
      p_filters: { table_number: 'T-07' },
    }));
    expect(rpcMock).toHaveBeenCalledWith('get_orders_counters_v6', expect.objectContaining({
      p_filters: { table_number: 'T-07' },
    }));
    expect(screen.getByTestId('orders-table-filter')).toHaveValue('T-07');
  });

  it('T12 typing a table writes table_number to the URL and to both RPCs; clearing removes it', async () => {
    renderRoute('/backoffice/orders');
    await screen.findByText(/ORD-001/);
    const input = screen.getByTestId('orders-table-filter');
    fireEvent.change(input, { target: { value: '  T-12 ' } });
    fireEvent.blur(input);
    await waitFor(() => expect(screen.getByTestId('location')).toHaveTextContent('table_number=T-12'));
    await waitFor(() => {
      expect(rpcMock).toHaveBeenCalledWith('get_orders_list_v8', expect.objectContaining({
        p_filters: { table_number: 'T-12' },
      }));
      expect(rpcMock).toHaveBeenCalledWith('get_orders_counters_v6', expect.objectContaining({
        p_filters: { table_number: 'T-12' },
      }));
    });
    fireEvent.change(input, { target: { value: '' } });
    fireEvent.blur(input);
    await waitFor(() => expect(screen.getByTestId('location')).not.toHaveTextContent('table_number'));
  });

  // Audit Sales 2026-11-21 — l'export ne couvrait que les pages chargées.
  it('T13 Export loads every remaining page of the window before writing the file', async () => {
    exportSpy.mockReset(); toastSuccessSpy.mockReset();
    rpcMock.mockImplementation((name: string, args: Record<string, unknown>) => {
      if (name !== 'get_orders_list_v8') return Promise.resolve({ data: SAMPLE_COUNTERS, error: null });
      return Promise.resolve(args.p_cursor_val === undefined
        ? { data: { lines: [SAMPLE_ROW], next_cursor_val: 'c1', next_cursor_id: 'o-1' }, error: null }
        : { data: { lines: [{ ...SAMPLE_ROW, id: 'o-2', order_number: 'ORD-002' }], next_cursor_val: null, next_cursor_id: null }, error: null });
    });
    renderRoute('/backoffice/orders?start=2026-05-01&end=2026-05-26');
    await screen.findByText(/ORD-001/);
    expect(screen.queryByText(/ORD-002/)).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: /Export/ }));
    await waitFor(() => expect(exportSpy).toHaveBeenCalledOnce());
    const [rows, start, end] = exportSpy.mock.calls[0]! as [{ id: string }[], string, string];
    expect(rows.map((r) => r.id)).toEqual(['o-1', 'o-2']);
    expect([start, end]).toEqual(['2026-05-01', '2026-05-26']);
    expect(toastSuccessSpy).toHaveBeenCalledWith('Exported 2 orders');
  });
});
