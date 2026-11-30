// Lot F4-03 (audit Finance 2026-11-30) — l'état des écrans comptables vit dans
// l'URL : un lien partagé rouvre la même vue, et un geste s'y écrit (donc le
// retour arrière depuis une fiche la retrouve). Grand livre, balance, plan
// comptable, trésorerie, Z-reports.

import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, useLocation } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import GeneralLedgerPage from '@/features/accounting/pages/GeneralLedgerPage.js';
import TrialBalancePage from '@/features/accounting/pages/TrialBalancePage.js';
import ChartOfAccountsPage from '@/features/accounting/pages/ChartOfAccountsPage.js';
import ZReportsListPage from '@/pages/cash-register/ZReportsListPage.js';

const mockRpc = vi.fn();

const ACCOUNTS = [
  { id: 'a-cash', code: '1110', name: 'Cash on Hand', account_class: 1, account_type: 'asset', balance_type: 'debit', is_postable: true, is_system: true, is_active: true, cash_flow_section: 'operating' },
  { id: 'a-bank', code: '1120', name: 'Bank Mandiri', account_class: 1, account_type: 'asset', balance_type: 'debit', is_postable: true, is_system: false, is_active: true, cash_flow_section: 'operating' },
  { id: 'a-sales', code: '4100', name: 'Sales', account_class: 4, account_type: 'revenue', balance_type: 'credit', is_postable: true, is_system: true, is_active: true, cash_flow_section: 'operating' },
];

interface Result { data: unknown; error: null }

vi.mock('@/lib/supabase.js', () => {
  function chain(table: string): Record<string, unknown> {
    const result: Result = { data: table === 'accounts' ? ACCOUNTS : [], error: null };
    const c: Record<string, unknown> = {
      select: () => c, is: () => c, eq: () => c, order: () => c, limit: () => c,
      gte: () => c, lte: () => c, in: () => c, range: () => c,
      then: (resolve: (v: Result) => unknown) => resolve(result),
    };
    return c;
  }
  return {
    supabase: {
      from: (table: string) => chain(table),
      rpc: (fn: string, args: unknown) => {
        const out = mockRpc(fn, args) as Result | undefined;
        return Promise.resolve(out ?? { data: null, error: null });
      },
    },
  };
});

vi.mock('@/stores/authStore.js', () => ({
  useAuthStore: (sel: (s: { hasPermission: () => boolean; user: { role_code: string } }) => unknown) =>
    sel({ hasPermission: () => true, user: { role_code: 'SUPER_ADMIN' } }),
}));

function SearchProbe() {
  const { search } = useLocation();
  return <output data-testid="search">{search}</output>;
}

function renderAt(entry: string, page: ReactNode): void {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={qc}>
      <MemoryRouter initialEntries={[entry]}>
        {page}
        <SearchProbe />
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

beforeEach(() => { mockRpc.mockReset(); });

const GL_PAGE = {
  account: { id: 'a-cash', code: '1110', name: 'Cash on Hand', account_class: 1, balance_type: 'debit', is_active: true },
  period: { start: '2026-05-01', end: '2026-05-31' },
  opening_balance: 0, total_debit: 0, total_credit: 0, lines: [], next_cursor: null,
};

describe('General ledger URL state', () => {
  beforeEach(() => {
    mockRpc.mockImplementation((fn: string) =>
      fn === 'get_general_ledger_v5' ? { data: GL_PAGE, error: null } : undefined);
  });

  it('reads the shared `account` key and writes the account back to the URL', async () => {
    renderAt('/backoffice/accounting/general-ledger?account=a-cash&start=2026-05-01&end=2026-05-26', <GeneralLedgerPage />);
    await waitFor(() => {
      expect(mockRpc).toHaveBeenCalledWith('get_general_ledger_v5', expect.objectContaining({
        p_account_id: 'a-cash', p_date_start: '2026-05-01', p_date_end: '2026-05-26',
      }));
    });
    await waitFor(() => { expect(screen.queryByRole('option', { name: /1120/ })).not.toBeNull(); });
    fireEvent.change(screen.getByTestId('gl-account-select'), { target: { value: 'a-bank' } });
    expect(screen.getByTestId('search')).toHaveTextContent('account=a-bank');
  });

  it('still opens a legacy `account_id` link, and drops it at the first choice', async () => {
    renderAt('/backoffice/accounting/general-ledger?account_id=a-cash', <GeneralLedgerPage />);
    await waitFor(() => {
      expect(mockRpc).toHaveBeenCalledWith('get_general_ledger_v5', expect.objectContaining({ p_account_id: 'a-cash' }));
    });
    await waitFor(() => { expect(screen.queryByRole('option', { name: /1120/ })).not.toBeNull(); });
    fireEvent.change(screen.getByTestId('gl-account-select'), { target: { value: 'a-bank' } });
    expect(screen.getByTestId('search').textContent).not.toContain('account_id');
  });
});

describe('Trial balance URL state', () => {
  it('reads the period from the URL and writes a change back', async () => {
    renderAt('/backoffice/accounting/trial-balance?start=2026-03-01&end=2026-03-31', <TrialBalancePage />);
    await waitFor(() => {
      expect(mockRpc).toHaveBeenCalledWith('get_trial_balance_v6', expect.objectContaining({
        p_date_start: '2026-03-01', p_date_end: '2026-03-31',
      }));
    });
    fireEvent.change(screen.getByTestId('tb-filter-start'), { target: { value: '2026-02-01' } });
    expect(screen.getByTestId('search')).toHaveTextContent('start=2026-02-01');
    expect(screen.getByTestId('search')).toHaveTextContent('end=2026-03-31');
  });
});

describe('Chart of accounts URL state', () => {
  it('restores class and search from the URL and writes them back', async () => {
    renderAt('/backoffice/accounting/chart-of-accounts?class=4', <ChartOfAccountsPage />);
    expect(await screen.findByTestId('coa-row-4100')).toBeInTheDocument();
    expect(screen.queryByTestId('coa-row-1110')).toBeNull();
    expect(screen.getByTestId('coa-class-filter')).toHaveValue('4');
    fireEvent.change(screen.getByTestId('coa-class-filter'), { target: { value: 'all' } });
    fireEvent.change(screen.getByTestId('coa-search'), { target: { value: 'bank' } });
    expect(screen.getByTestId('search').textContent).toBe('?q=bank');
    expect(screen.getByTestId('coa-row-1120')).toBeInTheDocument();
    expect(screen.queryByTestId('coa-row-1110')).toBeNull();
  });
});

describe('Z-reports URL state', () => {
  it('keeps the status filter in the URL', async () => {
    renderAt('/backoffice/finance/z-reports?status=signed', <ZReportsListPage />);
    expect(await screen.findByTestId('counter-signed')).toHaveAttribute('aria-pressed', 'true');
    fireEvent.click(screen.getByTestId('counter-draft'));
    expect(screen.getByTestId('search')).toHaveTextContent('status=draft');
    fireEvent.click(screen.getByTestId('counter-all'));
    expect(screen.getByTestId('search').textContent).toBe('');
  });
});
