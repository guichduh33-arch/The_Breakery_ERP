// apps/backoffice/src/pages/expenses/__tests__/ExpensesListPage.smoke.test.tsx
//
// Smoke de la liste des dépenses. Mocks des hooks de données + des permissions ;
// on vérifie l'ordre de lecture (titre AVANT les onglets), la BANDE DE COMPTEURS
// (qui a remplacé les tuiles de KPI et les pastilles de statut) et les lignes.

import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router-dom';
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
    useExpensesList:    () => ({ data: ROWS, isLoading: false, error: null }),
    useExpenseCategories: () => ({ data: CATS, isLoading: false, error: null }),
  };
});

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
    currentPerms = new Set();
    renderPage();
    expect(screen.queryByRole('heading', { name: /^Expenses$/i })).not.toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'My expenses' })).toBeInTheDocument();
    currentPerms = new Set(['expenses.read', 'expenses.create']);
  });
});
