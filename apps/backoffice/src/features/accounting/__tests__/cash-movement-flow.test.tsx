// Lot F1 (audit Finance du 2026-11-30) — l'aperçu d'un mouvement de caisse
// recopie la table VALUES de `record_cash_wallet_movement_v3`. Ce test fige les
// douze lignes : si la RPC change de table, il doit échouer avant l'écran.

import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { CASH_MOVEMENT_FLOW, CASH_MOVEMENT_GROUPS, cashMovementKeys } from '../utils/cashMovementFlow.js';
import { resolveMoneyAccount, expenseSettlementKey } from '../utils/accountRefs.js';

vi.mock('@/lib/supabase.js', () => ({ supabase: { rpc: vi.fn() } }));
vi.mock('@/stores/authStore.js', () => ({
  useAuthStore: <T,>(sel: (s: { hasPermission: () => boolean }) => T): T => sel({ hasPermission: () => true }),
}));
vi.mock('@/features/accounting-mappings/hooks/useMappings.js', () => ({
  useMappings: () => ({ data: undefined }),
}));
vi.mock('../hooks/useCashWallets.js', () => ({
  useCashWallets: () => ({
    data: [
      { account_code: '1110', account_name: 'Cash on Hand', balance: 620000 },
      { account_code: '1111', account_name: 'Petty Cash', balance: 0 },
    ],
  }),
}));

import { RecordCashMovementModal } from '../components/RecordCashMovementModal.js';

function wrap(ui: ReactNode) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(<QueryClientProvider client={qc}>{ui}</QueryClientProvider>);
}

describe('cash movement flow mirror', () => {
  it('mirrors the debit/credit table of record_cash_wallet_movement_v3', () => {
    expect(CASH_MOVEMENT_FLOW).toEqual({
      undepo_to_petty:   { from: 'CASH_WALLET_UNDEPOSITED', to: 'CASH_WALLET_PETTY' },
      petty_to_undepo:   { from: 'CASH_WALLET_PETTY', to: 'CASH_WALLET_UNDEPOSITED' },
      bank_deposit:      { from: 'CASH_WALLET_UNDEPOSITED', to: 'CASH_BANK_OPERATING' },
      boss_withdrawal:   { from: 'CASH_WALLET_UNDEPOSITED', to: 'OWNER_DRAWING' },
      small_money_lend:  { from: 'CASH_WALLET_SMALL_MONEY', to: 'CASH_WALLET_UNDEPOSITED' },
      small_money_repay: { from: 'CASH_WALLET_UNDEPOSITED', to: 'CASH_WALLET_SMALL_MONEY' },
      undepo_to_safe:    { from: 'CASH_WALLET_UNDEPOSITED', to: 'CASH_WALLET_SAFE' },
      safe_to_undepo:    { from: 'CASH_WALLET_SAFE', to: 'CASH_WALLET_UNDEPOSITED' },
      safe_to_petty:     { from: 'CASH_WALLET_SAFE', to: 'CASH_WALLET_PETTY' },
      safe_bank_deposit: { from: 'CASH_WALLET_SAFE', to: 'CASH_BANK_OPERATING' },
      adjustment_gain:   { from: 'SHIFT_CASH_VARIANCE_INCOME', to: 'WALLET' },
      adjustment_loss:   { from: 'WALLET', to: 'SHIFT_CASH_VARIANCE_EXPENSE' },
    });
  });

  it('puts every movement type in exactly one group', () => {
    const grouped = CASH_MOVEMENT_GROUPS.flatMap((g) => g.types).sort();
    expect(grouped).toEqual(Object.keys(CASH_MOVEMENT_FLOW).sort());
  });

  it('resolves an adjustment against the chosen wallet', () => {
    expect(cashMovementKeys('adjustment_gain', '11101')).toEqual({ from: 'SHIFT_CASH_VARIANCE_INCOME', to: 'CASH_WALLET_SAFE' });
    expect(cashMovementKeys('adjustment_loss', '1111')).toEqual({ from: 'CASH_WALLET_PETTY', to: 'SHIFT_CASH_VARIANCE_EXPENSE' });
  });

  it('prefers the live mapping, keeps the wallet label, and falls back without it', () => {
    expect(resolveMoneyAccount('CASH_BANK_OPERATING', [{ mapping_key: 'CASH_BANK_OPERATING', account_code: '1113', account_name: 'Bank BCA' }]))
      .toEqual({ code: '1113', name: 'Bank BCA' });
    expect(resolveMoneyAccount('CASH_WALLET_UNDEPOSITED', [{ mapping_key: 'CASH_WALLET_UNDEPOSITED', account_code: '1110', account_name: 'Cash on Hand' }]))
      .toEqual({ code: '1110', name: 'Undeposited Funds' });
    // Hors caisse, le repli ne recopie jamais un code : un mapping peut changer.
    expect(resolveMoneyAccount('EXPENSE_AP', undefined)).toEqual({ code: null, name: 'Expenses to pay (accounts payable)' });
    expect(resolveMoneyAccount('CASH_WALLET_SAFE', undefined)).toEqual({ code: '11101', name: 'Undeposited Funds — Safe' });
  });

  it('mirrors _expense_settlement_mapping_key', () => {
    expect(expenseSettlementKey('cash')).toBe('EXPENSE_CASH_OUT');
    expect(expenseSettlementKey('transfer')).toBe('EXPENSE_BANK_OUT');
    expect(expenseSettlementKey('card')).toBe('EXPENSE_CARD_OUT');
    expect(expenseSettlementKey('credit')).toBe('EXPENSE_AP');
    expect(expenseSettlementKey('cheque')).toBeNull();
  });
});

describe('RecordCashMovementModal preview', () => {
  it('shows nothing to post until an amount is typed', () => {
    wrap(<RecordCashMovementModal open onClose={vi.fn()} />);
    expect(screen.queryByTestId('cash-movement-consequence')).not.toBeInTheDocument();
  });

  it('names both accounts and the balances before and after', () => {
    wrap(<RecordCashMovementModal open onClose={vi.fn()} />);
    fireEvent.change(screen.getByTestId('cash-movement-amount'), { target: { value: '50000' } });
    const panel = screen.getByTestId('cash-movement-consequence');
    expect(panel).toHaveTextContent('Undeposited Funds · 1110');
    expect(panel).toHaveTextContent('Petty Cash · 1111');
    expect(panel).toHaveTextContent('Rp 620.000 → Rp 570.000');
    expect(panel).toHaveTextContent('Rp 0 → Rp 50.000');
    expect(panel).toHaveTextContent(/cannot be edited/i);
  });

  it('warns when the source box would go below zero', () => {
    wrap(<RecordCashMovementModal open onClose={vi.fn()} />);
    fireEvent.change(screen.getByTestId('cash-movement-type'), { target: { value: 'petty_to_undepo' } });
    fireEvent.change(screen.getByTestId('cash-movement-amount'), { target: { value: '1000' } });
    expect(screen.getByTestId('cash-movement-consequence')).toHaveTextContent(/goes below zero/i);
  });
});
