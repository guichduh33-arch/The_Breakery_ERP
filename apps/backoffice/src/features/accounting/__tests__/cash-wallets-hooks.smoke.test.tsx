import { describe, it, expect, vi, beforeEach } from 'vitest';
import { renderHook, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import React from 'react';

const rpc = vi.fn();
vi.mock('@/lib/supabase.js', () => ({ supabase: { rpc: (...a: unknown[]): unknown => rpc(...a) } }));

import { useCashWallets } from '../hooks/useCashWallets.js';
import { useRecordCashMovement } from '../hooks/useRecordCashMovement.js';

const wrapper = ({ children }: { children: React.ReactNode }) => {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return <QueryClientProvider client={qc}>{children}</QueryClientProvider>;
};

describe('useCashWallets', () => {
  beforeEach(() => rpc.mockReset());

  it('maps the balances RPC payload', async () => {
    rpc.mockResolvedValueOnce({ data: [
      { account_code: '1110', account_name: 'Cash on Hand', balance: 6453000 },
      { account_code: '1111', account_name: 'Petty Cash',  balance: 47200 },
      { account_code: '1117', account_name: 'Small Money', balance: 4000000 },
    ], error: null });

    const { result } = renderHook(() => useCashWallets(), { wrapper });
    await waitFor(() => expect(result.current.isSuccess).toBe(true));
    expect(result.current.data).toHaveLength(3);
    expect(rpc).toHaveBeenCalledWith('get_cash_wallet_balances_v5');
  });
});

describe('useRecordCashMovement — safe 11101', () => {
  beforeEach(() => rpc.mockReset());

  it('posts a transfer to the safe through record_cash_wallet_movement_v4', async () => {
    rpc.mockResolvedValueOnce({ data: { je_id: 'je-1', idempotent_replay: false }, error: null });
    const { result } = renderHook(() => useRecordCashMovement(), { wrapper });
    result.current.mutate({
      movementType: 'undepo_to_safe', amount: 500000, movementDate: '2026-11-30', remark: 'night drop',
    });
    await waitFor(() => expect(result.current.isSuccess).toBe(true));
    expect(rpc).toHaveBeenCalledWith('record_cash_wallet_movement_v4', expect.objectContaining({
      p_movement_type: 'undepo_to_safe', p_amount: 500000,
    }));
    expect(rpc.mock.calls[0]?.[1]).not.toHaveProperty('p_wallet_code');
  });

  it('sends the safe wallet code for a count adjustment', async () => {
    rpc.mockResolvedValueOnce({ data: { je_id: 'je-2', idempotent_replay: false }, error: null });
    const { result } = renderHook(() => useRecordCashMovement(), { wrapper });
    result.current.mutate({
      movementType: 'adjustment_loss', amount: 1000, movementDate: '2026-11-30',
      remark: 'count short', walletCode: '11101',
    });
    await waitFor(() => expect(result.current.isSuccess).toBe(true));
    expect(rpc).toHaveBeenCalledWith('record_cash_wallet_movement_v4', expect.objectContaining({
      p_movement_type: 'adjustment_loss', p_wallet_code: '11101',
    }));
  });

  // ADR-055 règle 6 : un dépôt bancaire au-dessus du seuil porte le second profil,
  // et un PIN faux revient en refus retourné (le compteur est commité côté serveur).
  it('sends the second approver and surfaces a returned approver PIN refusal', async () => {
    rpc.mockResolvedValueOnce({ data: { ok: false, error: 'invalid_approver_pin' }, error: null });
    const { result } = renderHook(() => useRecordCashMovement(), { wrapper });
    result.current.mutate({
      movementType: 'safe_bank_deposit', amount: 1500000, movementDate: '2026-12-05',
      remark: 'deposit', approverId: 'p-admin', approverPin: '654321',
    });
    await waitFor(() => expect(result.current.isError).toBe(true));
    expect(result.current.error?.message).toBe('invalid_approver_pin');
    expect(rpc).toHaveBeenCalledWith('record_cash_wallet_movement_v4', expect.objectContaining({
      p_approver_id: 'p-admin', p_approver_pin: '654321',
    }));
  });
});
