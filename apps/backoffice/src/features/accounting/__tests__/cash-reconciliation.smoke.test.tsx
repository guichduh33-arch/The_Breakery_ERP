// Le champ « Counted (physical) » n'était nommé que par son `placeholder` —
// effacé à la première frappe. Il porte désormais un vrai `<label>` : les
// requêtes passent de `getByPlaceholderText` à `getByLabelText`, qui est aussi
// ce que ferait un lecteur d'écran.

import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import React from 'react';

// Les deux doublures étaient typées `any` : toucher ce fichier fait entrer ses
// erreurs préexistantes dans le lint-ratchet, on les solde ici. Le typage ne
// change RIEN au comportement des mocks.
interface RpcResult { data: string | null; error: { message: string } | null }
const mockRpc = vi.fn<(...args: unknown[]) => Promise<RpcResult>>()
  .mockResolvedValue({ data: 'je-1', error: null });
vi.mock('@/lib/supabase.js', () => ({ supabase: { rpc: (...a: unknown[]) => mockRpc(...a) } }));

let mockCanAdjust = true;
interface AuthSlice { hasPermission: () => boolean }
vi.mock('@/stores/authStore.js', () => ({
  useAuthStore: <T,>(sel: (s: AuthSlice) => T): T => sel({ hasPermission: () => mockCanAdjust }),
}));

// Lot F1 : l'aperçu lit `accounting_mappings` ; le repli statique suffit ici.
vi.mock('@/features/accounting-mappings/hooks/useMappings.js', () => ({
  useMappings: () => ({ data: undefined }),
}));

import { CashReconciliationPanel, reconciliationRemark } from '../components/CashReconciliationPanel.js';

const wrapper = ({ children }: { children: React.ReactNode }) => {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return <QueryClientProvider client={qc}>{children}</QueryClientProvider>;
};

describe('CashReconciliationPanel', () => {
  beforeEach(() => {
    mockRpc.mockClear();
    mockCanAdjust = true;
  });

  it('computes the difference and enables booking when counted > GL', () => {
    render(
      <CashReconciliationPanel
        wallet={{ account_code: '1111', account_name: 'Petty Cash', balance: 47200 }}
      />,
      { wrapper },
    );
    fireEvent.change(screen.getByLabelText(/Counted/i), { target: { value: '50000' } });
    expect(screen.getByText(/Difference/i)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Review overage/i })).toBeEnabled();
  });

  it('shows "Balanced" and disables the button when counted equals GL', () => {
    render(
      <CashReconciliationPanel
        wallet={{ account_code: '1111', account_name: 'Petty Cash', balance: 47200 }}
      />,
      { wrapper },
    );
    fireEvent.change(screen.getByLabelText(/Counted/i), { target: { value: '47200' } });
    expect(screen.getByRole('button', { name: /Balanced/i })).toBeDisabled();
  });

  it('shows "shortage" label when counted < GL', () => {
    render(
      <CashReconciliationPanel
        wallet={{ account_code: '1110', account_name: 'Undeposited Funds', balance: 100000 }}
      />,
      { wrapper },
    );
    fireEvent.change(screen.getByLabelText(/Counted/i), { target: { value: '90000' } });
    expect(screen.getByRole('button', { name: /Review shortage/i })).toBeEnabled();
  });

  it('disables the Book button and shows hint when canAdjust is false', () => {
    mockCanAdjust = false;
    render(
      <CashReconciliationPanel
        wallet={{ account_code: '1111', account_name: 'Petty Cash', balance: 47200 }}
      />,
      { wrapper },
    );
    fireEvent.change(screen.getByLabelText(/Counted/i), { target: { value: '50000' } });
    expect(screen.getByRole('button', { name: /Review overage/i })).toBeDisabled();
    expect(screen.getByText(/Requires cash-adjust permission/i)).toBeInTheDocument();
  });

  // Lot F1 — le premier clic n'écrit plus rien : il montre l'écriture.
  it('posts nothing on the first click and shows the entry before posting', async () => {
    render(
      <CashReconciliationPanel
        wallet={{ account_code: '1110', account_name: 'Undeposited Funds', balance: 100000 }}
      />,
      { wrapper },
    );
    fireEvent.change(screen.getByLabelText(/Counted/i), { target: { value: '90000' } });
    fireEvent.click(screen.getByRole('button', { name: /Review shortage/i }));
    expect(mockRpc).not.toHaveBeenCalled();
    const panel = screen.getByTestId('cash-adjustment-consequence');
    expect(panel).toHaveTextContent('Undeposited Funds · 1110');
    // Sans mapping lu, aucun code n'est affirmé pour un compte hors caisse.
    expect(panel).toHaveTextContent('Cash variance loss');
    expect(panel).not.toHaveTextContent('5910');
    expect(panel).toHaveTextContent(/cannot be edited/i);
    fireEvent.click(screen.getByTestId('cash-adjustment-post'));
    await waitFor(() => expect(mockRpc).toHaveBeenCalledTimes(1));
    expect(mockRpc.mock.calls[0]?.[1]).toMatchObject({
      p_movement_type: 'adjustment_loss',
      p_amount: 10000,
      p_wallet_code: '1110',
    });
  });

  it('records a readable remark with formatted amounts', () => {
    expect(reconciliationRemark({ account_code: '1111', account_name: 'Petty Cash', balance: 620000 }, 600000))
      .toBe('Cash count Petty Cash: counted Rp 600.000, ledger Rp 620.000');
  });
});
