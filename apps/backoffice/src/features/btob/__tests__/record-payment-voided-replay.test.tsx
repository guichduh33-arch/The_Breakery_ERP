// Revue 2026-12-16 M1 : rejouer la clé d'un règlement annulé depuis renvoie le
// résultat figé d'origine avec `voided: true`. L'enveloppe reste valide et le
// récapitulatif signale l'annulation au lieu d'annoncer des factures soldées.
import { describe, it, expect, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { validPaymentResult, type RecordB2bPaymentResult } from '../hooks/useRecordB2bPayment.js';
import { RecordB2bPaymentSuccess } from '../components/RecordB2bPaymentSuccess.js';

vi.mock('@/lib/supabase.js', () => ({ supabase: { from: vi.fn(), rpc: vi.fn() } }));

const allocations = [{ invoice_id: 'inv-1', amount_applied: 100000, fully_settled: true }];
const result: RecordB2bPaymentResult = {
  payment_id: 'pay-1', payment_number: 'BP-0001', allocations, allocation: allocations,
  je_id: 'je-1', customer_balance_after: 0, allocated_total: 100000, unallocated: 0,
  idempotent_replay: true,
};

function renderSuccess(r: RecordB2bPaymentResult) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={qc}>
      <RecordB2bPaymentSuccess result={r} knownLabels={new Map([['inv-1', 'INV-001']])} onDone={vi.fn()} />
    </QueryClientProvider>,
  );
}

describe('replay of a voided B2B payment', () => {
  it('accepts the voided flag on a replay only', () => {
    expect(validPaymentResult({ ...result, voided: true }, 100000)).toBe(true);
    expect(validPaymentResult({ ...result, voided: false }, 100000)).toBe(true);
    expect(validPaymentResult({ ...result, idempotent_replay: false, voided: true }, 100000)).toBe(false);
    expect(validPaymentResult({ ...result, voided: 'yes' }, 100000)).toBe(false);
  });

  it('tells the user the payment was voided and no longer lists settled invoices', () => {
    renderSuccess({ ...result, voided: true });
    expect(screen.getByTestId('rp-success-voided')).toHaveTextContent(/voided afterwards/i);
    expect(screen.queryByTestId('rp-success-settled')).not.toBeInTheDocument();
  });

  it('shows the settled invoices of an active payment', () => {
    renderSuccess(result);
    expect(screen.queryByTestId('rp-success-voided')).not.toBeInTheDocument();
    expect(screen.getByTestId('rp-success-settled')).toHaveTextContent('INV-001');
  });
});
