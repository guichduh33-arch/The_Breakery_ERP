// apps/backoffice/src/pages/expenses/__tests__/ExpensesListPage.smoke.test.tsx
//
// Smoke de la liste des dépenses. Mocks des hooks de données + des permissions ;
// on vérifie l'ordre de lecture (titre AVANT les onglets), la BANDE DE COMPTEURS
// (qui a remplacé les tuiles de KPI et les pastilles de statut) et les lignes.

import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter, useLocation } from 'react-router-dom';
import ExpensesListPage from '@/pages/expenses/ExpensesListPage.js';
import type { ExpenseRow, ExpenseCategoryRow } from '@/features/expenses/hooks/useExpensesList.js';
import type * as UseExpensesListModule from '@/features/expenses/hooks/useExpensesList.js';

const ROWS: ExpenseRow[] = [
  {
    id:               'e-1',
    expense_number:   'EXP-202604-0001',
    expense_date:     '2026-04-17',
    description:      'Office supplies',
    expense_term_id: null, remarks: 'October details',
    vendor_name:      'Acme Stationary',
    category_id:      'cat-1',
    amount:           250000,
    vat_amount:       0,
    payment_method:   'cash',
    status:           'submitted',
    receipt_url:      null,
    je_id:            null,
    payment_je_id:    null,
    submitted_at:     '2026-04-17T00:00:00Z',
    submitted_by:     null,
    approved_at:      null,
    approved_by:      null,
    paid_at:          null,
    paid_by:          null,
    rejected_at:      null,
    rejected_reason:  null,
    approval_notes:   null,
    idempotency_key:  null,
    created_by:       null,
    created_at:       '2026-04-17T00:00:00Z',
    updated_at:       '2026-04-17T00:00:00Z',
    deleted_at:       null,
    is_historical_import:             false,
    invoice_exempt:                   false,
    auto_approved:                    false,
    current_approval_step:            0,
    required_approval_steps_snapshot: null,
    asset_type: null, asset_tax_group: null, asset_name: null, asset_quantity: null,
  },
  {
    id:               'e-2',
    expense_number:   'EXP-202604-0002',
    expense_date:     '2026-04-18',
    description:      'Electricity bill',
    expense_term_id: null, remarks: 'October details',
    vendor_name:      null,
    category_id:      'cat-2',
    amount:           1500000,
    vat_amount:       150000,
    payment_method:   'transfer',
    status:           'approved',
    receipt_url:      null,
    je_id:            'je-1',
    payment_je_id:    null,
    submitted_at:     '2026-04-18T00:00:00Z',
    submitted_by:     null,
    approved_at:      '2026-04-18T00:00:00Z',
    approved_by:      null,
    paid_at:          null,
    paid_by:          null,
    rejected_at:      null,
    rejected_reason:  null,
    approval_notes:   null,
    idempotency_key:  null,
    created_by:       null,
    created_at:       '2026-04-18T00:00:00Z',
    updated_at:       '2026-04-18T00:00:00Z',
    deleted_at:       null,
    is_historical_import:             false,
    invoice_exempt:                   false,
    auto_approved:                    false,
    current_approval_step:            0,
    required_approval_steps_snapshot: null,
    asset_type: null, asset_tax_group: null, asset_name: null, asset_quantity: null,
  },
];

const CATS: ExpenseCategoryRow[] = [
  { id: 'cat-1', code: 'OFFICE',  name: 'Office Supplies', description: null, is_active: true, account_id: 'acc-1', created_at: '', updated_at: '' },
  { id: 'cat-2', code: 'UTILITIES', name: 'Utilities',     description: null, is_active: true, account_id: 'acc-2', created_at: '', updated_at: '' },
];

vi.mock('@/features/expenses/hooks/useExpensesList.js', async (importOriginal) => {
  const actual = await importOriginal<typeof UseExpensesListModule>();
  return {
    ...actual,
    useExpenseCategories: () => ({ data: CATS, isLoading: false, error: null }),
  };
});

// Lot F7-01 : la table est fenêtrée et les compteurs sont comptés serveur. Le
// total « existant » (84) dépasse les deux lignes chargées : le pied doit le dire.
let hasMore = false;
let nextError: Error | null = null;
const fetchNextPage = vi.fn();
vi.mock('@/features/expenses/hooks/useExpensesWindow.js', () => ({
  useExpensesWindow: () => ({
    data: { pages: [{ rows: ROWS, total: hasMore ? 84 : 2, next: null }] },
    isLoading: false,
    error: nextError,
    hasNextPage: hasMore,
    isFetchingNextPage: false,
    fetchNextPage,
  }),
}));
vi.mock('@/features/expenses/hooks/useExpenseCounters.js', () => ({
  useExpenseCounters: () => ({
    isError: false,
    data: {
      all:       { count: hasMore ? 84 : 2, amount: hasMore ? null : 1750000 },
      draft:     { count: 0, amount: 0 },
      submitted: { count: 1, amount: 250000 },
      approved:  { count: 1, amount: 1500000 },
      rejected:  { count: 0, amount: 0 },
      paid:      { count: 0, amount: 0 },
    },
  }),
}));

let currentPerms = new Set<string>(['expenses.read', 'expenses.create']);
vi.mock('@/stores/authStore.js', () => ({
  useAuthStore: (sel: (s: { hasPermission: (p: string) => boolean }) => unknown) =>
    sel({ hasPermission: (p: string) => currentPerms.has(p) }),
}));

function renderPage(): ReturnType<typeof render> {
  const qc = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  return render(
    <QueryClientProvider client={qc}>
      <MemoryRouter>
        <ExpensesListPage />
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

describe('ExpensesListPage', () => {
  it('renders heading, the counter strip, and rows', () => {
    currentPerms = new Set(['expenses.read', 'expenses.create']);
    renderPage();
    expect(screen.getByRole('heading', { name: /^Expenses$/i })).toBeInTheDocument();
    expect(within(screen.getByTestId('counter-all')).getByText('2')).toBeInTheDocument();
    expect(within(screen.getByTestId('counter-submitted')).getByText('1')).toBeInTheDocument();
    expect(within(screen.getByTestId('counter-approved')).getByText('1')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /EXP-202604-0001/i })).toBeInTheDocument();
    expect(screen.getAllByText(/Office supplies/i).length).toBeGreaterThan(0);
  });

  it('declares loaded against existing, and loads the next window on demand (F7-01)', () => {
    currentPerms = new Set(['expenses.read', 'expenses.create']);
    hasMore = true;
    try {
      renderPage();
      expect(screen.getByTestId('expenses-footer-count')).toHaveTextContent('2 of 84 loaded');
      expect(screen.getByTestId('expenses-footer-count')).toHaveTextContent('to approve and to pay first');
      expect(screen.getByTestId('counter-all')).toHaveAttribute('title', expect.stringMatching(/Amount not totalled/));
      fireEvent.click(screen.getByTestId('expenses-load-more'));
      expect(fetchNextPage).toHaveBeenCalledTimes(1);
    } finally {
      hasMore = false;
    }
  });

  it('keeps the loaded rows when the next window fails', () => {
    currentPerms = new Set(['expenses.read', 'expenses.create']);
    nextError = new Error('network down');
    try {
      renderPage();
      expect(screen.getByTestId('expenses-next-error')).toHaveTextContent('Could not load more expenses: network down');
      expect(screen.getByRole('link', { name: /EXP-202604-0001/i })).toBeInTheDocument();
    } finally {
      nextError = null;
    }
  });

  it('hides Load more once everything is loaded, and totals the amount', () => {
    currentPerms = new Set(['expenses.read', 'expenses.create']);
    renderPage();
    expect(screen.getByTestId('expenses-footer-count')).toHaveTextContent('2 of 2 loaded');
    expect(screen.queryByTestId('expenses-load-more')).not.toBeInTheDocument();
    expect(screen.getByTestId('counter-all')).toHaveAttribute('title', expect.stringMatching(/across 2 expense/));
  });

  it('names the page before offering its sub-views', () => {
    // Les onglets étaient AU-DESSUS du <h1> : on choisissait la sous-vue d'une
    // page pas encore nommée. Le titre passe donc en premier dans le document.
    currentPerms = new Set(['expenses.read', 'expenses.create']);
    const { container } = renderPage();
    const h1      = container.querySelector('h1');
    const tablist = container.querySelector('[role="tablist"]');
    expect(h1).not.toBeNull();
    expect(tablist).not.toBeNull();
    expect(h1?.compareDocumentPosition(tablist as Node))
      .toBe(Node.DOCUMENT_POSITION_FOLLOWING);
  });

  it('drives the status filter from the counters — no second row of pills', () => {
    currentPerms = new Set(['expenses.read', 'expenses.create']);
    renderPage();
    // Le seul `tablist` restant est celui des sous-vues Expenses / Categories ;
    // les pastilles de statut ne sont plus des onglets, ce sont les compteurs.
    expect(screen.getAllByRole('tablist')).toHaveLength(1);
    expect(screen.getByTestId('counter-all')).toHaveAttribute('aria-pressed', 'true');
    fireEvent.click(screen.getByTestId('counter-submitted'));
    expect(screen.getByTestId('counter-submitted')).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByTestId('counter-all')).toHaveAttribute('aria-pressed', 'false');
  });

  it('marks an expense capitalised as equipment, and only that one', () => {
    currentPerms = new Set(['expenses.read', 'expenses.create']);
    const row = ROWS[1];
    if (row === undefined) throw new Error('fixture row missing');
    row.asset_type = 'equipment';
    try {
      renderPage();
      const badges = screen.getAllByTestId('expense-equipment-badge');
      expect(badges).toHaveLength(1);
      expect(badges[0]).toHaveTextContent('Equipment');
      expect(badges[0]).toHaveAttribute('title', expect.stringMatching(/depreciated, not expensed/));
    } finally {
      row.asset_type = null;
    }
  });

  it('shows the New expense CTA when create permission is granted', () => {
    currentPerms = new Set(['expenses.read', 'expenses.create']);
    renderPage();
    expect(screen.getByRole('button', { name: /New expense/i })).toBeInTheDocument();
  });

  it('hides the create CTA when only read permission is granted', () => {
    currentPerms = new Set(['expenses.read']);
    renderPage();
    expect(screen.queryByRole('button', { name: /New expense/i })).not.toBeInTheDocument();
    currentPerms = new Set(['expenses.read', 'expenses.create']);
  });

  it('opens the personal expense view without general read permission', () => {
    // D5 (Mamat, 2026-11-30) : la vue personnelle est celle de qui peut
    // SAISIR ses dépenses — `expenses.create` sans `expenses.read`.
    currentPerms = new Set(['expenses.create']);
    renderPage();
    expect(screen.queryByRole('heading', { name: /^Expenses$/i })).not.toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'My expenses' })).toBeInTheDocument();
    currentPerms = new Set(['expenses.read', 'expenses.create']);
  });

  it('shows an explicit restricted state to a role that can do nothing here (D5)', () => {
    currentPerms = new Set();
    renderPage();
    expect(screen.getByTestId('expenses-restricted')).toHaveTextContent('Access to expenses is restricted');
    expect(screen.getByTestId('expenses-restricted')).toHaveTextContent('expenses.create');
    expect(screen.queryByRole('heading', { name: 'My expenses' })).not.toBeInTheDocument();
    expect(screen.queryByTestId('expenses-table')).not.toBeInTheDocument();
    currentPerms = new Set(['expenses.read', 'expenses.create']);
  });

  it.each(['expenses.approve', 'expenses.pay', 'expenses.categories.manage'])(
    'keeps the page for a role holding only %s', (code) => {
      currentPerms = new Set([code]);
      renderPage();
      expect(screen.queryByTestId('expenses-restricted')).not.toBeInTheDocument();
      currentPerms = new Set(['expenses.read', 'expenses.create']);
    },
  );
});

/** Sonde d'adresse : ce que l'URL porte après un geste. */
function SearchProbe() {
  const { search } = useLocation();
  return <output data-testid="search">{search}</output>;
}

describe('ExpensesListPage URL state (F4-03)', () => {
  function renderAt(entry: string): void {
    currentPerms = new Set(['expenses.read', 'expenses.create']);
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={qc}>
        <MemoryRouter initialEntries={[entry]}>
          <ExpensesListPage />
          <SearchProbe />
        </MemoryRouter>
      </QueryClientProvider>,
    );
  }

  it('restores status, search, filters and tab from a shared link', () => {
    renderAt('/backoffice/expenses?status=approved&q=elec&method=cash&from=2026-04-01');
    expect(screen.getByTestId('counter-approved')).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByRole('textbox', { name: 'Search expenses' })).toHaveValue('elec');
    expect(screen.getByRole('combobox', { name: 'Payment method filter' })).toHaveValue('cash');
    expect(screen.getByLabelText('From date')).toHaveValue('2026-04-01');
  });

  it('writes a filter change into the URL and drops a default value', () => {
    renderAt('/backoffice/expenses');
    fireEvent.click(screen.getByTestId('counter-submitted'));
    expect(screen.getByTestId('search')).toHaveTextContent('status=submitted');
    fireEvent.click(screen.getByTestId('counter-all'));
    expect(screen.getByTestId('search').textContent).toBe('');
  });

  it('falls back to defaults on unknown values', () => {
    renderAt('/backoffice/expenses?status=bogus&tab=nope');
    expect(screen.getByTestId('counter-all')).toHaveAttribute('aria-pressed', 'true');
  });

  it('carries a breadcrumb derived from the menu', () => {
    renderAt('/backoffice/expenses');
    const nav = screen.getByRole('navigation', { name: 'Breadcrumb' });
    expect(nav).toHaveTextContent(/Finance.*Money.*Expenses/);
    expect(within(nav).getByText('Expenses')).toHaveAttribute('aria-current', 'page');
  });
});
