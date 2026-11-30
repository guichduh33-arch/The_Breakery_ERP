// apps/backoffice/src/features/accounting/__tests__/chart-of-accounts.smoke.test.tsx
//
// Session 26b / Wave 1.E — smoke for ChartOfAccountsPage.
//   T1 — Renders accounts + class filter narrows visible rows.
//   T2 — Toggle invokes update_account_active_v1 when canWrite=true.
//   T3 — Toggle button disabled when canWrite=false.

import { describe, it, expect, vi, beforeEach } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import ChartOfAccountsPage from '@/features/accounting/pages/ChartOfAccountsPage.js';

const mockRpc = vi.fn();

const ACCOUNTS = [
  {
    id: 'a1', code: '1110', name: 'Cash on Hand',
    account_class: 1, account_type: 'asset', balance_type: 'debit',
    is_postable: true, is_system: true, is_active: true, cash_flow_section: 'operating',
  },
  {
    id: 'a2', code: '4100', name: 'Sales Revenue Food',
    account_class: 4, account_type: 'revenue', balance_type: 'credit',
    is_postable: true, is_system: true, is_active: true, cash_flow_section: 'operating',
  },
  // Lot F6-07 : un compte de regroupement et son enfant (préfixe de code).
  {
    id: 'a0', code: '111', name: 'Cash and equivalents',
    account_class: 1, account_type: 'asset', balance_type: 'debit',
    is_postable: false, is_system: false, is_active: true, cash_flow_section: 'operating',
  },
  {
    id: 'a3', code: '5910', name: 'Cash Variance Loss',
    account_class: 6, account_type: 'expense', balance_type: 'debit',
    is_postable: true, is_system: false, is_active: true, cash_flow_section: 'operating',
  },
];

interface RpcResult { data: unknown; error: { message: string } | null }

// Lot F6-07 : arguments reçus par la balance (colonne Solde).
const TB_ARGS: { p_date_start: string; p_date_end: string }[] = [];

// Lot F8-04 : la lecture du plan comptable peut échouer (erreur ≠ vide).
let MOCK_FROM_ERROR: { message: string } | null = null;

vi.mock('@/lib/supabase.js', () => {
  function buildChain() {
    const result: RpcResult = MOCK_FROM_ERROR === null
      ? { data: ACCOUNTS, error: null }
      : { data: null, error: MOCK_FROM_ERROR };
    type Resolver = (v: RpcResult) => unknown;
    const chain: Record<string, unknown> = {
      select: () => chain,
      is:     () => chain,
      order:  () => chain,
      then:   (resolve: Resolver) => resolve(result),
    };
    return chain;
  }
  return {
    supabase: {
      from: () => buildChain(),
      rpc:  (fn: string, args: unknown) => {
        // Lot F6-07 : la colonne Solde lit la balance du jour — servie ici
        // hors `mockRpc`, qui ne compte que les écritures (toggle).
        if (fn === 'get_trial_balance_v6') {
          TB_ARGS.push(args as { p_date_start: string; p_date_end: string });
          // Balance [1er janvier, aujourd'hui] : `balance` = cumul à la date
          // de fin pour 1/2/3, net de l'exercice pour 4/5/6 (corps de la RPC).
          return Promise.resolve({ data: {
            period: { start: '2026-01-01', end: '2026-11-30' },
            lines: [{
              account_id: 'a1', code: '1110', name: 'Cash on Hand', account_class: 1,
              balance_type: 'debit', total_debit: 500_000, total_credit: 0,
              balance: 2_500_000, opening_balance: 2_000_000,
            }, {
              account_id: 'a2', code: '4100', name: 'Sales Revenue Food', account_class: 4,
              balance_type: 'credit', total_debit: 0, total_credit: 7_000_000,
              balance: 7_000_000, opening_balance: 0,
            }],
            total_debit: 500_000, total_credit: 500_000, balanced: true, delta: 0,
          }, error: null });
        }
        const out = mockRpc(fn, args) as RpcResult | undefined;
        return Promise.resolve(out ?? {
          data: { account_id: 'a3', code: '5910', is_active: false, no_op: false },
          error: null,
        });
      },
    },
  };
});

let MOCK_CAN_WRITE = true;
vi.mock('@/stores/authStore.js', () => ({
  useAuthStore: (sel: (s: { hasPermission: (p: string) => boolean }) => unknown) =>
    sel({ hasPermission: (p: string) => (p === 'accounting.coa.write' ? MOCK_CAN_WRITE : true) }),
}));

function newClient(): QueryClient {
  return new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
}

function renderPage(): void {
  render(
    <QueryClientProvider client={newClient()}>
      <MemoryRouter>
        <ChartOfAccountsPage />
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

describe('ChartOfAccountsPage (S26b Wave 1)', () => {
  beforeEach(() => {
    mockRpc.mockReset();
    MOCK_CAN_WRITE = true;
    MOCK_FROM_ERROR = null;
  });

  // Lot F8-04 (audit Finance 2026-11-30) : un échec n'affirme jamais un plan
  // comptable vide.
  it('T5 — a load failure shows the error banner, never "No accounts"', async () => {
    MOCK_FROM_ERROR = { message: 'permission denied for table accounts' };
    renderPage();
    const banner = await screen.findByTestId('coa-error');
    expect(banner).toHaveAttribute('role', 'alert');
    expect(screen.queryByText('No accounts match filters.')).toBeNull();
    expect(screen.getByRole('button', { name: 'Try again' })).toBeInTheDocument();
  });

  it('T6 — the active state is written, not carried by a glyph', async () => {
    renderPage();
    expect(await screen.findByTestId('coa-active-1110')).toHaveTextContent('Active');
  });

  it('T1 — renders accounts and class filter narrows visible rows', async () => {
    renderPage();
    await waitFor(() => {
      expect(screen.queryByTestId('coa-row-1110')).not.toBeNull();
      expect(screen.queryByTestId('coa-row-4100')).not.toBeNull();
      expect(screen.queryByTestId('coa-row-5910')).not.toBeNull();
    });

    // Filter by class 4 (Revenue) → only 4100 remains.
    fireEvent.change(screen.getByTestId('coa-class-filter'), { target: { value: '4' } });
    await waitFor(() => {
      expect(screen.queryByTestId('coa-row-1110')).toBeNull();
      expect(screen.queryByTestId('coa-row-4100')).not.toBeNull();
      expect(screen.queryByTestId('coa-row-5910')).toBeNull();
    });
  });

  it('T2 — toggle invokes update_account_active_v1 when canWrite=true', async () => {
    renderPage();
    const btn = await screen.findByTestId('coa-toggle-5910');
    expect(btn).toBeEnabled();
    fireEvent.click(btn);
    // Lot F1 (audit Finance) : la désactivation passe par une confirmation.
    expect(mockRpc).not.toHaveBeenCalled();
    fireEvent.click(await screen.findByTestId('coa-confirm-deactivate'));
    await waitFor(() => {
      expect(mockRpc).toHaveBeenCalledWith(
        'update_account_active_v1',
        expect.objectContaining({ p_account_id: 'a3', p_is_active: false }),
      );
    });
  });

  it('T4 — deactivating a system account warns that automatic entries post to it', async () => {
    renderPage();
    fireEvent.click(await screen.findByTestId('coa-toggle-1110'));
    expect(await screen.findByTestId('coa-confirm-system')).toHaveTextContent(/system account/);
    expect(mockRpc).not.toHaveBeenCalled();
  });

  it('T3 — toggle button disabled when canWrite=false', async () => {
    MOCK_CAN_WRITE = false;
    renderPage();
    const btn = await screen.findByTestId('coa-toggle-5910');
    expect(btn).toBeDisabled();
  });

  // Lot F6-07 — hiérarchie par code, regroupement distingué, colonne Solde.
  it('T7 — group nesting, balance today for 1/2/3 and year to date for 4/5/6', async () => {
    TB_ARGS.length = 0;
    renderPage();
    expect(await screen.findByTestId('coa-balance-1110')).toHaveTextContent('2.500.000');
    // UNE balance sur l'exercice civil en cours, jusqu'à aujourd'hui.
    expect(TB_ARGS[0]?.p_date_start).toMatch(/^\d{4}-01-01$/);
    expect(TB_ARGS[0]?.p_date_start.slice(0, 4)).toBe(TB_ARGS[0]?.p_date_end.slice(0, 4));
    // Classe 1 : solde du jour, sans mention ; classe 4 : net de l'exercice.
    expect(screen.getByTestId('coa-balance-1110')).not.toHaveTextContent(/year to date/);
    expect(screen.getByTestId('coa-balance-4100')).toHaveTextContent('7.000.000');
    expect(screen.getByTestId('coa-balance-4100')).toHaveTextContent(/year to date/);
    // Classe 6 sans mouvement sur l'exercice : zéro, au cumul d'exercice.
    expect(screen.getByTestId('coa-balance-5910')).toHaveTextContent(/Rp\s?0\s*year to date/);
    // 1110 est sous le regroupement 111 ; le regroupement n'a pas de solde propre.
    expect(screen.getByTestId('coa-code-1110').closest('td')).toHaveAttribute('data-depth', '1');
    expect(screen.getByTestId('coa-group-111')).toHaveTextContent(/not postable/);
    expect(screen.getByTestId('coa-balance-111')).toHaveTextContent('—');
  });
});
