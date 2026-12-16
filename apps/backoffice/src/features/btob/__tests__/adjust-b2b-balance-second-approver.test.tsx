// ADR-055 règle 6 (2026-12-05) : un passage en perte B2B au-delà de
// 1 000 000 IDR exige un second profil. Le modal montre le champ au-delà du
// seuil, verrouille l'envoi tant qu'il manque, puis transmet le profil et son
// PIN. Le serveur reste juge (pgTAP `antifraud_lot4_second_profil`).
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { AdjustB2bBalanceModal } from '../components/AdjustB2bBalanceModal.js';

const rpcMock = vi.fn((fn: string) => {
  if (fn === 'list_second_approvers_v1') {
    return Promise.resolve({
      data: [{ id: 'p-admin', full_name: 'Ayu Admin', employee_code: 'EMP009', role_code: 'ADMIN' }],
      error: null,
    });
  }
  return Promise.resolve({
    data: {
      customer_id: 'b1', balance_before: 3000000, balance_after: 1500000,
      delta: -1500000, je_id: 'je-1', audit_log_id: 'al-1', idempotent_replay: false,
    },
    error: null,
  });
});

vi.mock('@/lib/supabase.js', () => ({
  supabase: { rpc: (...args: unknown[]) => rpcMock(...(args as [string])) },
}));

function renderModal() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={qc}>
      <AdjustB2bBalanceModal customerId="b1" customerName="Hotel Kuta" open onClose={vi.fn()} />
    </QueryClientProvider>,
  );
}

function fillBase(amount: string) {
  fireEvent.change(screen.getByLabelText(/write-down amount/i), { target: { value: amount } });
  fireEvent.change(screen.getByLabelText(/reason/i), { target: { value: 'bad debt' } });
  fireEvent.change(screen.getByLabelText(/manager pin/i), { target: { value: '123456' } });
}

describe('AdjustB2bBalanceModal — second approval (ADR-055 rule 6)', () => {
  beforeEach(() => rpcMock.mockClear());

  it('does not ask for a second person at or under 1,000,000', () => {
    renderModal();
    fillBase('1000000');
    expect(screen.queryByTestId('second-approver-field')).toBeNull();
    expect(screen.getByRole('button', { name: /adjust balance/i })).toBeEnabled();
  });

  it('does not ask for a second person on an invalid (negative) amount', () => {
    renderModal();
    fillBase('-1500000');
    expect(screen.queryByTestId('second-approver-field')).toBeNull();
    expect(screen.getByRole('button', { name: /adjust balance/i })).toBeDisabled();
  });

  it('locks a large write-off until a second person and their PIN are given, then sends them', async () => {
    renderModal();
    fillBase('1500000');
    expect(screen.getByTestId('second-approver-field')).toBeInTheDocument();
    const submit = screen.getByRole('button', { name: /adjust balance/i });
    expect(submit).toBeDisabled();

    await waitFor(() => expect(screen.getByRole('option', { name: /Ayu Admin/ })).toBeInTheDocument());
    expect(rpcMock).toHaveBeenCalledWith('list_second_approvers_v1', { p_permission: 'b2b.balance.adjust' });
    fireEvent.change(screen.getByLabelText(/approved by/i), { target: { value: 'p-admin' } });
    expect(submit).toBeDisabled();
    fireEvent.change(screen.getByLabelText(/their pin/i), { target: { value: '654321' } });
    expect(submit).toBeEnabled();

    fireEvent.click(submit);
    await waitFor(() => expect(rpcMock).toHaveBeenCalledWith('adjust_b2b_balance_v5', expect.anything()));
    const call = rpcMock.mock.calls.find((c) => c[0] === 'adjust_b2b_balance_v5') as unknown as [string, Record<string, unknown>];
    expect(call[1].p_delta).toBe(-1500000);
    expect(call[1].p_approver_id).toBe('p-admin');
    expect(call[1].p_approver_pin).toBe('654321');
  });
});
