// S76 — smoke du modal d'ajustement d'encours B2B (inventaire ⚫ #13).
//
// fireEvent, not userEvent — @testing-library/user-event is not a BO
// devDependency (cf. suppliers-crud.smoke.test.tsx: "no user-event in the
// BO toolchain"); adding it would be an out-of-scope lockfile change for
// this task. Coverage is equivalent for this controlled-input form.
import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { AdjustB2bBalanceModal } from '../components/AdjustB2bBalanceModal.js';

const rpcMock = vi.fn(() => Promise.resolve({
  data: {
    customer_id: 'b1', balance_before: 250000, balance_after: 200000,
    delta: -50000, je_id: 'je-1', audit_log_id: 'al-1', idempotent_replay: false,
  },
  error: null,
}));

vi.mock('@/lib/supabase.js', () => ({
  supabase: { rpc: (...args: unknown[]) => rpcMock(...(args as [])) },
}));

function renderModal(onClose = vi.fn()) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={qc}>
      <AdjustB2bBalanceModal customerId="b1" customerName="Hotel Kuta" open onClose={onClose} />
    </QueryClientProvider>,
  );
}

describe('AdjustB2bBalanceModal', () => {
  it('submits the write-down as a negative delta + reason + PIN to adjust_b2b_balance_v5 with an idempotency key', async () => {
    renderModal();
    fireEvent.change(screen.getByLabelText(/write-down amount/i), { target: { value: '50000' } });
    fireEvent.change(screen.getByLabelText(/reason/i), { target: { value: 'write-off drift' } });
    fireEvent.change(screen.getByLabelText(/manager pin/i), { target: { value: '123456' } });
    fireEvent.click(screen.getByRole('button', { name: /adjust balance/i }));
    await waitFor(() => expect(rpcMock).toHaveBeenCalledTimes(1));
    const [fn, args] = rpcMock.mock.calls[0] as unknown as [string, Record<string, unknown>];
    expect(fn).toBe('adjust_b2b_balance_v5');
    expect(args.p_customer_id).toBe('b1');
    expect(args.p_delta).toBe(-50000);
    expect(args.p_reason).toBe('write-off drift');
    expect(args.p_manager_pin).toBe('123456');
    expect(typeof args.p_idempotency_key).toBe('string');
  });

  it('disables submit while the amount is empty or reason/PIN empty', () => {
    renderModal();
    expect(screen.getByRole('button', { name: /adjust balance/i })).toBeDisabled();
  });

  it('only accepts a write-down and points increases to a B2B order', () => {
    renderModal();
    expect(screen.getByText(/to increase what a customer owes, create a b2b order/i)).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText(/write-down amount/i), { target: { value: '-5000' } });
    fireEvent.change(screen.getByLabelText(/reason/i), { target: { value: 'late fee' } });
    fireEvent.change(screen.getByLabelText(/manager pin/i), { target: { value: '123456' } });
    expect(screen.getByLabelText(/write-down amount/i)).toHaveAttribute('aria-invalid', 'true');
    expect(screen.getByRole('button', { name: /adjust balance/i })).toBeDisabled();
  });

  it('explains a write-down larger than the open invoices', async () => {
    rpcMock.mockImplementationOnce(() => Promise.resolve({
      data: null,
      error: { message: 'adjustment_exceeds_open_invoices (open: 150000.00, amount: 200000.00)' },
    }) as never);
    renderModal();
    fireEvent.change(screen.getByLabelText(/write-down amount/i), { target: { value: '200000' } });
    fireEvent.change(screen.getByLabelText(/reason/i), { target: { value: 'write-off drift' } });
    fireEvent.change(screen.getByLabelText(/manager pin/i), { target: { value: '123456' } });
    fireEvent.click(screen.getByRole('button', { name: /adjust balance/i }));
    expect(await screen.findByRole('alert')).toHaveTextContent(/larger than the customer's open invoices/i);
  });

  it('clears delta/reason/PIN when reopened after a cancel (open-keyed reset)', () => {
    // The modal stays mounted with only `open` toggling — typed values
    // (including the manager PIN) must not survive a Cancel/reopen cycle.
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const tree = (open: boolean) => (
      <QueryClientProvider client={qc}>
        <AdjustB2bBalanceModal customerId="b1" customerName="Hotel Kuta" open={open} onClose={vi.fn()} />
      </QueryClientProvider>
    );
    const { rerender } = render(tree(true));
    fireEvent.change(screen.getByLabelText(/write-down amount/i), { target: { value: '50000' } });
    fireEvent.change(screen.getByLabelText(/reason/i), { target: { value: 'write-off drift' } });
    fireEvent.change(screen.getByLabelText(/manager pin/i), { target: { value: '123456' } });
    expect(screen.getByLabelText(/manager pin/i)).toHaveValue('123456');

    rerender(tree(false)); // cancel/close — component stays mounted
    rerender(tree(true));  // reopen

    expect(screen.getByLabelText(/write-down amount/i)).toHaveValue(null);
    expect(screen.getByLabelText(/reason/i)).toHaveValue('');
    expect(screen.getByLabelText(/manager pin/i)).toHaveValue('');
    expect(screen.getByRole('button', { name: /adjust balance/i })).toBeDisabled();
  });
});
