// apps/backoffice/src/features/btob/__tests__/void-b2b-payment-modal.test.tsx
//
// Lot A (2026-12-16) — annulation d'un règlement B2B (void_b2b_payment_v1) :
// motif d'au moins 10 caractères avec une lettre, PIN, refus serveur traduits
// en consignes (règlement rapproché → défaire le rapprochement d'abord), PIN
// faux retourné en { ok:false }.

import { describe, it, expect, vi, beforeEach } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { VoidB2bPaymentModal, isVoidReasonValid } from '../components/VoidB2bPaymentModal.js';
import { classifyVoidError } from '../hooks/useVoidB2bPayment.js';

const mockRpc = vi.fn();
vi.mock('@/lib/supabase.js', () => ({
  supabase: { rpc: (fn: string, args: unknown) => Promise.resolve(mockRpc(fn, args)) },
}));

const PAYMENT = { id: 'pay-1', payment_number: 'BP-2026-0007', customer_id: 'cust-1', amount: 250_000 };

function renderModal(onClose = vi.fn()) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  render(
    <QueryClientProvider client={client}>
      <VoidB2bPaymentModal open payment={PAYMENT} onClose={onClose} />
    </QueryClientProvider>,
  );
  return { onClose };
}

function fill(reason = 'Duplicate entry of the bank transfer', pin = '123456') {
  fireEvent.change(screen.getByTestId('vb2b-reason'), { target: { value: reason } });
  fireEvent.change(screen.getByTestId('vb2b-pin'), { target: { value: pin } });
}

describe('VoidB2bPaymentModal', () => {
  beforeEach(() => { mockRpc.mockReset(); });

  it('requires a reason of 10 characters with a letter and a full PIN', () => {
    expect(isVoidReasonValid('1234567890')).toBe(false);
    expect(isVoidReasonValid('   short  ')).toBe(false);
    expect(isVoidReasonValid('Wrong customer')).toBe(true);
    renderModal();
    fill('1234567890');
    expect(screen.getByTestId('vb2b-confirm')).toBeDisabled();
    fill('Wrong customer', '12');
    expect(screen.getByTestId('vb2b-confirm')).toBeDisabled();
    fill('Wrong customer', '123456');
    expect(screen.getByTestId('vb2b-confirm')).toBeEnabled();
  });

  it('sends the void with the reason, the PIN and one idempotency key, then closes', async () => {
    mockRpc.mockReturnValue({ data: { ok: true, payment_id: 'pay-1', payment_number: 'BP-2026-0007',
      customer_balance_after: 250_000, reopened_invoice_ids: [], idempotent_replay: false }, error: null });
    const { onClose } = renderModal();
    fill();
    fireEvent.click(screen.getByTestId('vb2b-confirm'));
    await waitFor(() => expect(onClose).toHaveBeenCalled());
    expect(mockRpc).toHaveBeenCalledWith('void_b2b_payment_v1', expect.objectContaining({
      p_payment_id: 'pay-1', p_reason: 'Duplicate entry of the bank transfer', p_manager_pin: '123456',
    }));
    const [, args] = mockRpc.mock.calls[0] as [string, Record<string, unknown>];
    expect(String(args.p_idempotency_key)).toMatch(/^[0-9a-f-]{36}$/);
  });

  it('explains that a reconciled payment must be unmatched first', async () => {
    mockRpc.mockReturnValue({ data: null, error: { code: 'P0001', message: 'payment_reconciled_unmatch_first' } });
    renderModal();
    fill();
    fireEvent.click(screen.getByTestId('vb2b-confirm'));
    expect(await screen.findByTestId('vb2b-error')).toHaveTextContent(/Unmatch it in Bank reconciliation first/);
  });

  it('explains that deposited cash cannot be voided', async () => {
    mockRpc.mockReturnValue({ data: null, error: { code: 'P0001', message: 'cash_already_deposited' } });
    renderModal();
    fill();
    fireEvent.click(screen.getByTestId('vb2b-confirm'));
    expect(await screen.findByTestId('vb2b-error')).toHaveTextContent(/Cash has left the undeposited cash wallet/);
  });

  it('clears the PIN after a returned invalid_pin refusal', async () => {
    mockRpc.mockReturnValue({ data: { ok: false, error: 'invalid_pin' }, error: null });
    renderModal();
    fill();
    fireEvent.click(screen.getByTestId('vb2b-confirm'));
    expect(await screen.findByTestId('vb2b-error')).toHaveTextContent('Incorrect PIN');
    expect(screen.getByTestId('vb2b-pin')).toHaveValue('');
  });

  it('classifies the server refusals', () => {
    expect(classifyVoidError('payment_in_bank_transit_unmark_first')).toBe('payment_in_transit');
    expect(classifyVoidError('payment_already_voided')).toBe('payment_already_voided');
    expect(classifyVoidError('permission_denied: b2b.payment.void')).toBe('permission_denied');
    expect(classifyVoidError('bank_period_finalized')).toBe('bank_period_finalized');
    expect(classifyVoidError('cash_already_deposited')).toBe('cash_already_deposited');
    expect(classifyVoidError('period_undefined: no fiscal period covers 2026-12-16')).toBe('fiscal_period_closed');
  });
});
